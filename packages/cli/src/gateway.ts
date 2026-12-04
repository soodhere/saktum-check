// v0.20: self-hosted gateway. One governed HTTP endpoint (JSON-RPC over HTTP, MCP Streamable HTTP without streaming)
// fronting many MCP servers for many agents. Each (agent, server) pair runs behind its own Saktum proxy process, so
// every protection (mandates, approvals, Cedar, flows, quarantine, signed receipts) applies unchanged.
import { createServer, type Server } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, timingSafeEqual, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { sha256Tag } from "@saktum/sign";

export interface GatewayConfig {
  servers: Record<string, { command?: string; args?: string[]; env?: Record<string, string>; url?: string }>;
  agents: { name: string; mandate: string; agentKey: string; tokenSha256: string }[];
  dir?: string; proxyOptions?: string[];
}
export function addGatewayAgent(configPath: string, a: { name: string; mandate: string; agentKey: string }) {
  const cfg: GatewayConfig = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : { servers: {}, agents: [] };
  const token = "sgw_" + randomBytes(24).toString("base64url");
  cfg.agents = cfg.agents.filter((x) => x.name !== a.name).concat([{ ...a, tokenSha256: sha256Tag(token) }]);
  writeFileSync(configPath, JSON.stringify(cfg, null, 2) + "\n");
  return token;
}
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export async function startGateway(configPath: string, o: { port: number; host?: string; maxBytes?: number; timeoutMs?: number; launcher?: string[] }) {
  const base = dirname(resolve(configPath)); const abs = (p: string) => (isAbsolute(p) ? p : join(base, p));
  const cfg: GatewayConfig = JSON.parse(readFileSync(configPath, "utf8"));
  const dir = abs(cfg.dir ?? "gateway-data"); mkdirSync(dir, { recursive: true });
  const max = o.maxBytes ?? 5_000_000, timeout = o.timeoutMs ?? 60_000;
  const self = o.launcher ?? [...process.execArgv, process.argv[1]!]; // the saktum CLI itself, run by this Node
  type Child = { p: ChildProcess; buf: string; next: number; waiting: Map<number, (m: Record<string, unknown>) => void>; init?: Record<string, unknown> };
  const children = new Map<string, Promise<Child>>();
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, "-");
  function child(agent: GatewayConfig["agents"][number], server: string): Promise<Child> {
    const key = `${agent.name}\u0000${server}`; const have = children.get(key); if (have) return have;
    const made = (async () => {
      const s = cfg.servers[server]!;
      const target = s.url ? [process.execPath, ...self, "bridge", s.url] : [s.command!, ...(s.args ?? [])];
      const args = [...self, "proxy", "--mandate", abs(agent.mandate), "--agent-key", abs(agent.agentKey), "--enforce",
        "--receipts", join(dir, `${safe(agent.name)}.jsonl`), "--approvals", join(dir, `${safe(agent.name)}-approvals.json`), ...(cfg.proxyOptions ?? []), "--", ...target];
      const p = spawn(process.execPath, args, { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, ...(s.env ?? {}) } });
      const c: Child = { p, buf: "", next: 1, waiting: new Map() };
      p.stdout!.on("data", (d) => { c.buf += d; let i; while ((i = c.buf.indexOf("\n")) >= 0) { const line = c.buf.slice(0, i); c.buf = c.buf.slice(i + 1);
        try { const m = JSON.parse(line) as Record<string, unknown>; const w = c.waiting.get(m.id as number); if (w) { c.waiting.delete(m.id as number); w(m); } } catch { /* ignore non-JSON */ } } });
      p.on("exit", () => { children.delete(key); for (const w of c.waiting.values()) w({ error: { code: -32000, message: "the governed server stopped" } }); c.waiting.clear(); });
      const init = await send(c, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "saktum-gateway", version: "1" } });
      if (init.error) throw new Error(String((init.error as { message?: string }).message ?? "initialize failed"));
      c.init = init.result as Record<string, unknown>; p.stdin!.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      // v0.20.1: list the tools once, so the proxy knows each tool's annotations (for example read-only) even when a
      // client calls a tool without listing tools first.
      await send(c, "tools/list", {});
      return c;
    })();
    children.set(key, made); made.catch(() => children.delete(key)); return made;
  }
  function send(c: Child, method: string, params: unknown): Promise<Record<string, unknown>> {
    return new Promise((ok) => { const id = c.next++; const t = setTimeout(() => { c.waiting.delete(id); ok({ error: { code: -32000, message: "the governed server did not answer in time" } }); }, timeout);
      c.waiting.set(id, (m) => { clearTimeout(t); ok(m); }); c.p.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
  }
  const srv: Server = createServer(async (req, res) => {
    const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body)); };
    const url = new URL(req.url ?? "/", "http://gateway");
    if (url.pathname === "/health") return reply(200, { ok: true, servers: Object.keys(cfg.servers), agents: cfg.agents.length });
    const m = url.pathname.match(/^\/mcp\/([^/]+)$/); if (!m || !cfg.servers[decodeURIComponent(m[1]!)]) return reply(404, { error: "unknown server" });
    if (req.method !== "POST") return reply(405, { error: "this gateway answers JSON-RPC over POST (no streaming)" }, { allow: "POST" });
    const tok = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""); const h = tok ? sha256Tag(tok) : "";
    const agent = cfg.agents.find((a) => h && same(a.tokenSha256, h)); if (!agent) return reply(401, { error: "a valid agent token is required (Authorization: Bearer <token>)" });
    const chunks: Buffer[] = []; let size = 0;
    for await (const ch of req) { size += (ch as Buffer).length; if (size > max) return reply(413, { error: "request too large" }); chunks.push(ch as Buffer); }
    let msg: { jsonrpc?: string; id?: unknown; method?: string; params?: unknown };
    try { msg = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
    let c: Child; try { c = await child(agent, decodeURIComponent(m[1]!)); } catch (e) { return reply(502, { jsonrpc: "2.0", id: msg.id ?? null, error: { code: -32000, message: `could not start the governed server: ${(e as Error).message}` } }); }
    const sid = { "mcp-session-id": String(req.headers["mcp-session-id"] ?? randomUUID()) };
    if (msg.id === undefined || msg.id === null) { if (msg.method && msg.method !== "notifications/initialized") c.p.stdin!.write(JSON.stringify(msg) + "\n"); res.writeHead(202, sid).end(); return; }
    if (msg.method === "initialize") return reply(200, { jsonrpc: "2.0", id: msg.id, result: c.init }, sid);
    const r = await send(c, String(msg.method), msg.params);
    reply(200, { jsonrpc: "2.0", id: msg.id, ...(r.error ? { error: r.error } : { result: r.result }) }, sid);
  });
  srv.on("close", () => { for (const p of children.values()) p.then((c) => c.p.kill()).catch(() => undefined); });
  await new Promise<void>((ok) => srv.listen(o.port, o.host ?? "127.0.0.1", () => ok()));
  return srv;
}
