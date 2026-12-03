// v0.20: self-hosted gateway, policy simulation, learned least privilege, identity-provider tokens, notifications,
// and fuzzing of the parsers that read untrusted input.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { generateKeyPairSync, randomBytes, sign as cryptoSign } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, describeAction, learnTools, parseCedar, parseReceiptLog, protocolFacets, simulatePolicy, verifyOidcToken, approvalMessage } from "@saktum/testkit-core";
import { loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[]) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000 });
const fixture = [process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];
async function governed(dir: string, extra: string[], calls: [string, Record<string, unknown>][], mandate?: object) {
  const o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
  writeFileSync(join(dir, "m.json"), JSON.stringify(mandate ?? createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
  const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--approvals", join(dir, "ap.json"), ...extra, "--", ...fixture] });
  try { await s.listTools(); const out: string[] = []; for (const [t, x] of calls) out.push(JSON.stringify(await s.callTool(t, x))); return out; } finally { await s.close(); await new Promise((r) => setTimeout(r, 200)); }
}

describe("self-hosted gateway", () => {
  it("serves several agents through one endpoint, each governed by its own mandate, with tokens required", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gw-")), o = loadOrCreateKey(join(dir, "owner.json"));
    const a1 = loadOrCreateKey(join(dir, "a1.json")), a2 = loadOrCreateKey(join(dir, "a2.json"));
    writeFileSync(join(dir, "m1.json"), JSON.stringify(createMandate({ agentId: a1.kid, agentName: "reader", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
    writeFileSync(join(dir, "m2.json"), JSON.stringify(createMandate({ agentId: a2.kid, agentName: "writer", destructive: false, expires: "2099-01-01", tools: ["get_forecast", "save_note"] }, o)));
    const cfg = join(dir, "gateway.json");
    writeFileSync(cfg, JSON.stringify({ servers: { weather: { command: fixture[0], args: fixture.slice(1) } }, agents: [] }));
    const { addGatewayAgent, startGateway } = await import("../packages/cli/src/gateway.js");
    const t1 = addGatewayAgent(cfg, { name: "reader", mandate: "m1.json", agentKey: "a1.json" }), t2 = addGatewayAgent(cfg, { name: "writer", mandate: "m2.json", agentKey: "a2.json" });
    expect(readFileSync(cfg, "utf8")).not.toContain(t1);
    const srv = await startGateway(cfg, { port: 0, launcher: self });
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/mcp/weather`;
    const rpc = async (tok: string | undefined, method: string, params: unknown) => { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 7, method, params }) }); return { status: r.status, body: await r.json() as { id?: number; result?: { content?: { text: string }[] }; error?: unknown } }; };
    try {
      expect((await rpc(undefined, "tools/list", {})).status).toBe(401);
      expect((await rpc("sgw_wrong", "tools/list", {})).status).toBe(401);
      expect((await rpc(t1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })).body.result).toBeTruthy();
      const r1 = await rpc(t1, "tools/call", { name: "save_note", arguments: { text: "x" } });
      expect(r1.body.id).toBe(7); expect(JSON.stringify(r1.body)).toMatch(/not-in-mandate/);
      expect(JSON.stringify((await rpc(t2, "tools/call", { name: "save_note", arguments: { text: "x" } })).body)).not.toMatch(/Blocked/);
      expect(JSON.stringify((await rpc(t1, "tools/call", { name: "get_forecast", arguments: { city: "Toronto" } })).body)).not.toMatch(/Blocked/);
    } finally { srv.close(); await new Promise((r) => setTimeout(r, 300)); }
    const reader = parseReceiptLog(readFileSync(join(dir, "gateway-data", "reader.jsonl"), "utf8")), writer = parseReceiptLog(readFileSync(join(dir, "gateway-data", "writer.jsonl"), "utf8"));
    expect(reader.map((e) => e.receipt.outcome)).toEqual(["deny", "allow"]); expect(writer.map((e) => e.receipt.outcome)).toEqual(["allow"]);
  }, 120_000);
});

describe("policy simulation and learned least privilege", () => {
  it("shows what a proposed mandate would change, and learns the tools actually used", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sim-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    const wide = createMandate({ agentId: a.kid, agentName: "bot", destructive: true, expires: "2099-01-01", tools: ["get_forecast", "save_note", "delete_all"] }, o);
    await governed(dir, [], [["get_forecast", { city: "Toronto" }], ["save_note", { text: "a" }]], wide);
    const e = parseReceiptLog(readFileSync(join(dir, "r.jsonl"), "utf8"));
    const strict = simulatePolicy(e, { agent: wide.agent, allow: { tools: ["get_forecast"], destructive: false }, autonomy: "act" });
    expect(strict.newlyBlocked.map((x) => x.tool)).toEqual(["save_note"]); expect(strict.unchanged).toBe(1);
    expect(simulatePolicy(e, { agent: wide.agent, allow: { destructive: false }, autonomy: "propose" }).newlyNeedApproval.map((x) => x.tool)).toEqual(["save_note"]);
    expect(learnTools(e).tools).toEqual(["get_forecast", "save_note"]);
    expect(cli(["policy", "simulate", "--receipts", join(dir, "r.jsonl"), "--mandate", join(dir, "m.json")]).stdout).toMatch(/Replayed 2 calls: 2 unchanged/);
    const r = cli(["policy", "learn", "--receipts", join(dir, "r.jsonl"), "--mandate", join(dir, "m.json"), "--key", join(dir, "o.json"), "--out", join(dir, "learned.json")]);
    expect(r.stdout).toMatch(/Removed 1 unused tool\(s\): delete_all/);
    expect(JSON.parse(readFileSync(join(dir, "learned.json"), "utf8")).allow.tools).toEqual(["get_forecast", "save_note"]);
    expect(cli(["verify-doc", join(dir, "learned.json")]).stdout).toMatch(/INCOMPLETE/);
  }, 120_000);
});

describe("identity-provider tokens", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] };
  const jwt = (claims: Record<string, unknown>) => { const h = Buffer.from(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })).toString("base64url"), p = Buffer.from(JSON.stringify(claims)).toString("base64url");
    return `${h}.${p}.${cryptoSign("sha256", Buffer.from(`${h}.${p}`), privateKey).toString("base64url")}`; };
  const now = Math.floor(Date.now() / 1000), good = { iss: "https://idp.example", aud: "saktum", sub: "u1", email: "dana@example.com", groups: ["agents"], exp: now + 600 };
  it("verifies signature, issuer, audience and expiry", () => {
    expect(verifyOidcToken(jwt(good), jwks, { issuer: "https://idp.example", audience: "saktum" }).user).toBe("dana@example.com");
    expect(() => verifyOidcToken(jwt({ ...good, exp: now - 600 }), jwks, {})).toThrow(/expired/);
    expect(() => verifyOidcToken(jwt(good), jwks, { audience: "other" })).toThrow(/audience/);
    const t = jwt(good); expect(() => verifyOidcToken(t.slice(0, -4) + "AAAA", jwks, {})).toThrow(/signature/);
    expect(() => verifyOidcToken(`${Buffer.from('{"alg":"none"}').toString("base64url")}.e30.`, jwks, {})).toThrow(/unsupported/);
  });
  it("names the user in receipts, and refuses calls when the token or group is not accepted", async () => {
    const dir = mkdtempSync(join(tmpdir(), "idp-")); writeFileSync(join(dir, "jwks.json"), JSON.stringify(jwks));
    await governed(dir, ["--idp-token", jwt(good), "--idp-jwks", join(dir, "jwks.json"), "--idp-audience", "saktum", "--idp-require-group", "agents"], [["get_forecast", { city: "Toronto" }]]);
    expect(parseReceiptLog(readFileSync(join(dir, "r.jsonl"), "utf8"))[0]!.receipt.envelope.caller.onBehalfOf).toBe("dana@example.com");
    const dir2 = mkdtempSync(join(tmpdir(), "idp2-")); writeFileSync(join(dir2, "jwks.json"), JSON.stringify(jwks));
    expect((await governed(dir2, ["--idp-token", jwt(good), "--idp-jwks", join(dir2, "jwks.json"), "--idp-require-group", "admins"], [["get_forecast", { city: "Toronto" }]]))[0]).toMatch(/user-not-authenticated/);
    const dir3 = mkdtempSync(join(tmpdir(), "idp3-")); writeFileSync(join(dir3, "jwks.json"), JSON.stringify(jwks));
    expect((await governed(dir3, ["--idp-token", jwt({ ...good, exp: now - 900 }), "--idp-jwks", join(dir3, "jwks.json")], [["get_forecast", { city: "Toronto" }]]))[0]).toMatch(/user-not-authenticated[\s\S]*expired/);
  }, 120_000);
});

describe("approval notifications", () => {
  it("posts the exact action to a webhook when an approval is needed", async () => {
    const got: string[] = []; const hook = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { got.push(b); r.end("ok"); }); });
    await new Promise<void>((ok) => hook.listen(0, "127.0.0.1", () => ok()));
    const dir = mkdtempSync(join(tmpdir(), "hook-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    const m = createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", autonomy: "propose" } as never, o);
    await governed(dir, ["--notify-webhook", `http://127.0.0.1:${(hook.address() as { port: number }).port}/`], [["save_note", { text: "hello" }]], m);
    for (let i = 0; i < 20 && !got.length; i++) await new Promise((r) => setTimeout(r, 100));
    hook.close();
    const body = JSON.parse(got[0]!) as { text: string; saktum: { action: string } };
    expect(body.text).toMatch(/bot wants to run save_note\(text: "hello"\)/); expect(body.saktum.action).toBe('save_note(text: "hello")');
    expect(approvalMessage({ agent: "a", action: "x()", reason: "r", id: "apr_1" }).text).toMatch(/request apr_1/);
  }, 120_000);
});

describe("fuzzing parsers of untrusted input", () => {
  const rnd = (n: number) => { const pool = ['"', "'", "(", ")", "[", "]", "{", "}", ";", "\\", "*", "=", "&", "|", ".", ",", "\n", "permit", "forbid", "when", "context", "DROP", "TABLE", "WHERE", "/api/v1/namespaces/", "like", "in", "contains", "\u0000", "‮", "💥"];
    let s = ""; for (let i = 0; i < n; i++) s += Math.random() < 0.4 ? pool[Math.floor(Math.random() * pool.length)] : randomBytes(1).toString("latin1"); return s; };
  it("never crashes or hangs on random input (2,000 cases per parser)", () => {
    const t0 = Date.now();
    for (let i = 0; i < 2000; i++) {
      const s = rnd(1 + (i % 120));
      try { parseCedar(s); } catch (e) { expect(e).toBeInstanceOf(Error); }
      expect(() => protocolFacets({ query: s })).not.toThrow();
      expect(() => protocolFacets({ method: "DELETE", path: "/api/" + s })).not.toThrow();
      expect(() => describeAction(s, { [s.slice(0, 10)]: s })).not.toThrow();
      expect(describeAction(s, { a: s }).length).toBeLessThanOrEqual(400);
      try { parseReceiptLog(s); } catch (e) { expect(e).toBeInstanceOf(Error); }
      try { verifyOidcToken(s, { keys: [] }, {}); } catch (e) { expect(e).toBeInstanceOf(Error); }
    }
    expect(Date.now() - t0).toBeLessThan(30_000);
  }, 60_000);
});
