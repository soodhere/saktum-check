// v0.19: saktum setup, Cedar operators, multi-signal quarantine, signed A2A callers, console token and inbox, CSV.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, describeAction, evaluateCedar, listPending, parseCedar, recordPending } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const launcher = JSON.stringify([process.execPath, ...self]);
const cli = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
const fixture = [process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];

describe("saktum setup", () => {
  it("governs a configured server in one step, and undo restores the original", async () => {
    const dir = mkdtempSync(join(tmpdir(), "setup-")), cfg = join(dir, "claude_desktop_config.json");
    const original = JSON.stringify({ mcpServers: { weather: { command: fixture[0], args: fixture.slice(1) } } }, null, 2);
    writeFileSync(cfg, original);
    const r = cli(["setup", "--config", cfg, "--yes", "--dir", join(dir, "agent")], { SAKTUM_SETUP_LAUNCHER: launcher });
    expect(r.stdout).toMatch(/weather is now governed by Saktum \(2 tools: 1 read, 1 change data/);
    const entry = (JSON.parse(readFileSync(cfg, "utf8")) as { mcpServers: Record<string, { command: string; args: string[] }> }).mcpServers.weather!;
    expect(entry.args).toEqual(expect.arrayContaining(["proxy", "--enforce", "--"]));
    expect(readdirSync(dir).some((f) => f.includes(".saktum-backup-"))).toBe(true);
    const s = await connect({ kind: "stdio", command: entry.command, args: entry.args });
    try { await s.listTools();
      expect(JSON.stringify(await s.callTool("get_forecast", { city: "Toronto" }))).not.toMatch(/Blocked/);
      expect(JSON.stringify(await s.callTool("save_note", { text: "hello" }))).toMatch(/approval-needed/);
    } finally { await s.close(); await new Promise((x) => setTimeout(x, 200)); }
    // v0.19.1: the pending approval names the exact action, so the approver sees what they are approving
    expect(listPending(join(dir, "agent", "approvals.json"))[0]!.action).toBe('save_note(text: "hello")');
    expect(existsSync(join(dir, "agent", "receipts.jsonl"))).toBe(true);
    expect(cli(["setup", "--undo", cfg]).stdout).toMatch(/Restored/);
    expect(readFileSync(cfg, "utf8")).toBe(original);
  }, 120_000);
  it("governs a Claude Code project server where it lives (projects[folder].mcpServers), leaving the rest of the file alone (v0.21)", () => {
    const dir = mkdtempSync(join(tmpdir(), "setup3-")), cfg = join(dir, ".claude.json");
    writeFileSync(cfg, JSON.stringify({ numStartups: 3, projects: { "/work/app": { allowedTools: [], mcpServers: { weather: { command: fixture[0], args: fixture.slice(1) } } } } }, null, 2));
    const r = cli(["setup", "--config", cfg, "--yes", "--dir", join(dir, "agent")], { SAKTUM_SETUP_LAUNCHER: launcher });
    expect(r.stdout).toMatch(/weather is now governed/);
    const j = JSON.parse(readFileSync(cfg, "utf8")) as { numStartups: number; mcpServers?: unknown; projects: Record<string, { mcpServers: Record<string, { args: string[] }> }> };
    expect(j.projects["/work/app"]!.mcpServers.weather!.args).toEqual(expect.arrayContaining(["proxy", "--enforce"]));
    expect(j.mcpServers).toBeUndefined(); expect(j.numStartups).toBe(3);
  }, 120_000);
  it("changes nothing in a dry run, and skips servers already governed", () => {
    const dir = mkdtempSync(join(tmpdir(), "setup2-")), cfg = join(dir, "mcp.json");
    const text = JSON.stringify({ servers: { weather: { command: fixture[0], args: fixture.slice(1) }, done: { command: "npx", args: ["-y", "saktum", "proxy", "--mandate", "m.json", "--", "x"] } } });
    writeFileSync(cfg, text);
    expect(cli(["setup", "--config", cfg, "--server", "weather", "--yes", "--dry-run", "--dir", join(dir, "a")], { SAKTUM_SETUP_LAUNCHER: launcher }).stdout).toMatch(/Dry run/);
    expect(readFileSync(cfg, "utf8")).toBe(text);
    expect(cli(["setup", "--config", cfg, "--server", "done", "--yes"]).stdout).not.toMatch(/now governed/);
  }, 120_000);
});

describe("Cedar operators", () => {
  it("supports in-lists, like wildcards and contains", () => {
    const p = parseCedar('permit(principal, action, resource);\nforbid(principal, action, resource) when { context.city in ["Paris", "Rome"] };\nforbid(principal, action, resource) when { context.path like "/prod/*" };\nforbid(principal, action, resource) when { context.tags.contains("secret") };');
    const ev = (c: Record<string, unknown>) => evaluateCedar(p, { principal: "a", action: "x", resource: "s", context: c }).code;
    expect(ev({ city: "Rome" })).toBe("cedar-forbid"); expect(ev({ city: "Oslo" })).toBe("ok");
    expect(ev({ path: "/prod/db" })).toBe("cedar-forbid"); expect(ev({ path: "/dev/db" })).toBe("ok");
    expect(ev({ tags: ["public", "secret"] })).toBe("cedar-forbid"); expect(ev({ tags: ["public"] })).toBe("ok");
  });
});

describe("multi-signal quarantine", () => {
  it("quarantines after repeated toxic-flow attempts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qt-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
    writeFileSync(join(dir, "f.json"), JSON.stringify([{ after: { tools: ["get_forecast"] }, refuse: ["get_forecast"] }]));
    const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--revocations", join(dir, "rev.json"), "--flows", join(dir, "f.json"), "--quarantine", "toxic=2", "--", ...fixture] });
    const out: string[] = [];
    try { await s.listTools(); for (const c of ["Toronto", "Paris", "Rome", "Oslo"]) out.push(JSON.stringify(await s.callTool("get_forecast", { city: c }))); } finally { await s.close(); await new Promise((x) => setTimeout(x, 200)); }
    expect(out[1]).toMatch(/toxic-flow/); expect(out[3]).toMatch(/quarantined|revoked/);
    expect(readFileSync(join(dir, "rev.json"), "utf8")).toMatch(/quarantine: 2 toxic-flow attempts/);
  }, 120_000);
});

describe("signed A2A callers", () => {
  it("accepts only fresh, body-bound proofs from allowed agents, and refuses replays", async () => {
    const dir = mkdtempSync(join(tmpdir(), "a2as-"));
    const peer = createServer((_q, r) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } })); });
    await new Promise<void>((ok) => peer.listen(0, "127.0.0.1", () => ok()));
    const { a2aProxy, a2aProof } = await import("../packages/cli/src/a2a.js");
    const me = loadOrCreateKey(join(dir, "me.json")), caller = generateSigningKey(), stranger = generateSigningKey();
    const px = await a2aProxy({ upstream: `http://127.0.0.1:${(peer.address() as { port: number }).port}/`, port: 0, allowMethods: ["message/send"], key: me, receipts: join(dir, "r.jsonl"), requireSigned: [caller.kid] });
    const url = `http://127.0.0.1:${(px.address() as { port: number }).port}/`;
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "message/send", params: { text: "hi" } });
    const send = async (proof?: string, b = body) => (await fetch(url, { method: "POST", body: b, headers: proof ? { "x-saktum-proof": proof } : {} })).text();
    expect(await send()).toMatch(/unauthenticated-caller/);
    expect(await send(a2aProof(body, stranger))).toMatch(/unauthenticated-caller/);
    const good = a2aProof(body, caller);
    expect(await send(good)).toMatch(/"ok":true/);
    expect(await send(good)).toMatch(/unauthenticated-caller/); // replay
    expect(await send(a2aProof(body, caller), body.replace("hi", "pay"))).toMatch(/unauthenticated-caller/); // body changed
    px.close(); peer.close();
  }, 60_000);
});

describe("console access and inbox, and CSV export", () => {
  it("requires the access token and shows one inbox across agents", async () => {
    const dir = mkdtempSync(join(tmpdir(), "con2-")), o = generateSigningKey();
    const m1 = createMandate({ agentId: generateSigningKey().kid, agentName: "billing-bot", destructive: false, expires: "2099-01-01" }, o);
    const m2 = createMandate({ agentId: generateSigningKey().kid, agentName: "release-bot", destructive: false, expires: "2099-01-01" }, o);
    recordPending(join(dir, "a1.json"), { id: "req-a", tool: "refund", reason: "over threshold", agent: "billing-bot" });
    recordPending(join(dir, "a2.json"), { id: "req-b", tool: "deploy", reason: "production", agent: "release-bot" });
    writeFileSync(join(dir, "r.jsonl"), "");
    const { startConsole } = await import("../packages/cli/src/console.js");
    const srv = await startConsole({ receipts: [join(dir, "r.jsonl")], approvals: [join(dir, "a1.json"), join(dir, "a2.json")], mandate: [m1, m2], key: o, port: 0, token: "t0k" });
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    expect((await fetch(`${base}/api/state`)).status).toBe(401);
    const st = await (await fetch(`${base}/api/state?token=t0k`)).json() as { pending: { id: string; set: number; agentName: string }[] };
    expect(st.pending.map((p) => p.agentName).sort()).toEqual(["billing-bot", "release-bot"]);
    const b = st.pending.find((p) => p.id === "req-b")!;
    expect((await fetch(`${base}/api/approve?token=t0k`, { method: "POST", body: JSON.stringify({ id: b.id, set: b.set }) })).status).toBe(200);
    srv.close();
  });
  it("exports receipts as CSV with entry hashes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "csv-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
    const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--", ...fixture] });
    try { await s.listTools(); await s.callTool("get_forecast", { city: "Toronto" }); await s.callTool("save_note", { text: "x" }); } finally { await s.close(); await new Promise((x) => setTimeout(x, 200)); }
    expect(cli(["receipts", "csv", join(dir, "r.jsonl"), "--out", join(dir, "r.csv")]).stdout).toMatch(/2 receipts written/);
    const lines = readFileSync(join(dir, "r.csv"), "utf8").trim().split("\n");
    expect(lines[0]).toBe("seq,issued_at,agent,protocol,tool,outcome,code,reason,entry_hash"); expect(lines).toHaveLength(3);
  }, 120_000);
});

describe("approvals show the exact action (v0.19.1)", () => {
  it("summarises the tool and arguments, shortening long values and hiding secrets", () => {
    expect(describeAction("run_query", { query: "DROP TABLE customers" })).toBe('run_query(query: "DROP TABLE customers")');
    expect(describeAction("refund", { amount: 120, currency: "CAD" })).toBe('refund(amount: 120, currency: "CAD")');
    expect(describeAction("login", { password: "hunter2" })).toBe('login(password: "[hidden]")');
    expect(describeAction("send", { text: "token ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2" })).toMatch(/\[hidden\]/);
    expect(describeAction("note", { text: "x".repeat(300) }).length).toBeLessThan(160);
  });
});

