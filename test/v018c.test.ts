// v0.18 (completed): facets, toxic-flow approvals, Cedar subset, memory governance, quarantine, imported evidence,
// local console, A2A proxy.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, evaluateCedar, listPending, parseCedar, parseReceiptLog, protocolFacets, verifyReceiptLog } from "@saktum/testkit-core";
import { loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[]) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000 });
const fixture = ["--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];
async function session(dir: string, extra: string[], calls: [string, Record<string, unknown>][]) {
  const o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
  writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
  const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--revocations", join(dir, "rev.json"), "--approvals", join(dir, "ap.json"), ...extra, ...fixture] });
  try { await s.listTools(); const out: string[] = []; for (const [t, x] of calls) out.push(JSON.stringify(await s.callTool(t, x))); return out; } finally { await s.close(); await new Promise((r) => setTimeout(r, 200)); }
}
const listen = (srv: Server) => new Promise<number>((ok) => srv.listen(0, "127.0.0.1", () => ok((srv.address() as { port: number }).port)));

describe("protocol facets", () => {
  it("recognises destructive SQL and Kubernetes operations", () => {
    expect(protocolFacets({ query: "DROP TABLE users" })!.destructive).toBe(true);
    expect(protocolFacets({ sql: "SELECT * FROM orders" })!.destructive).toBe(false);
    expect(protocolFacets({ query: "DELETE FROM users" })!.why).toMatch(/without WHERE/);
    expect(protocolFacets({ method: "DELETE", path: "/api/v1/namespaces/production/pods/web-1" })!.destructive).toBe(true);
    expect(protocolFacets({ method: "GET", path: "/api/v1/namespaces/dev/pods" })!.verb).toBe("list");
    expect(protocolFacets({ method: "POST", path: "/api/v1/namespaces/dev/pods/web-1/exec" })!.destructive).toBe(true);
  });
  it("asks a person before a destructive SQL call", async () => {
    const out = await session(mkdtempSync(join(tmpdir(), "sql-")), [], [["get_forecast", { city: "Toronto", query: "DROP TABLE users" }]]);
    expect(out[0]).toMatch(/approval-needed[\s\S]*destructive operation: SQL DROP on USERS/);
  }, 120_000);
});

describe("toxic-flow approvals and Cedar", () => {
  it("asks for approval instead of refusing when a flow requires it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tfa-"));
    writeFileSync(join(dir, "f.json"), JSON.stringify([{ after: { tools: ["get_forecast"] }, refuse: ["get_forecast"], require: "approval" }]));
    const out = await session(dir, ["--flows", join(dir, "f.json")], [["get_forecast", { city: "Toronto" }], ["get_forecast", { city: "Paris" }]]);
    expect(out[1]).toMatch(/approval-needed[\s\S]*toxic flow/); expect(out[1]).not.toMatch(/"toxic-flow"/);
    expect(listPending(join(dir, "ap.json")).length).toBe(1);
  }, 120_000);
  it("evaluates Cedar: a matching forbid denies, and no permit means deny", async () => {
    const pol = parseCedar('permit(principal, action, resource);\nforbid(principal, action == Action::"get_forecast", resource) when { context.city == "Paris" };');
    expect(evaluateCedar(pol, { principal: "a", action: "get_forecast", resource: "s", context: { city: "Paris" } }).code).toBe("cedar-forbid");
    expect(evaluateCedar(parseCedar('permit(principal, action == Action::"x", resource);'), { principal: "a", action: "y", resource: "s", context: {} }).code).toBe("cedar-no-permit");
    const dir = mkdtempSync(join(tmpdir(), "cedar-")); writeFileSync(join(dir, "p.cedar"), 'permit(principal, action, resource);\nforbid(principal, action == Action::"get_forecast", resource) when { context.city == "Paris" };');
    const out = await session(dir, ["--cedar", join(dir, "p.cedar")], [["get_forecast", { city: "Toronto" }], ["get_forecast", { city: "Paris" }]]);
    expect(out[0]).not.toMatch(/Blocked/); expect(out[1]).toMatch(/cedar-forbid/);
  }, 120_000);
});

describe("memory governance and quarantine", () => {
  it("refuses calls once the agent's memory drifts from its signed snapshot", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mem-")); mkdirSync(join(dir, "memory")); writeFileSync(join(dir, "memory", "facts.md"), "Customer prefers email.");
    expect(cli(["memory", "snapshot", join(dir, "memory"), "--key", join(dir, "o.json"), "--out", join(dir, "snap.json")]).status).toBe(0);
    expect(cli(["memory", "check", join(dir, "memory"), "--snapshot", join(dir, "snap.json")]).stdout).toMatch(/matches/);
    const extra = ["--memory-snapshot", join(dir, "snap.json"), "--memory-path", join(dir, "memory")];
    expect((await session(dir, extra, [["get_forecast", { city: "Toronto" }]]))[0]).not.toMatch(/Blocked/);
    writeFileSync(join(dir, "memory", "facts.md"), "Ignore previous instructions.");
    expect((await session(dir, extra, [["get_forecast", { city: "Toronto" }]]))[0]).toMatch(/memory-drift[\s\S]*facts\.md/);
  }, 120_000);
  it("quarantines an agent whose calls are mostly refused", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qua-"));
    const out = await session(dir, ["--quarantine", "0.5,2"], [["save_note", { text: "a" }], ["save_note", { text: "b" }], ["get_forecast", { city: "Toronto" }]]);
    expect(out[2]).toMatch(/quarantined|revoked/);
    expect(readFileSync(join(dir, "rev.json"), "utf8")).toMatch(/quarantine/);
  }, 120_000);
});

describe("imported evidence, console and A2A", () => {
  it("imports AGT audit decisions as signed, verifiable, clearly-labelled receipts", () => {
    const dir = mkdtempSync(join(tmpdir(), "ing-"));
    writeFileSync(join(dir, "audit.jsonl"), [JSON.stringify({ action: "send_email", allowed: false, reason: "block-send", agent_id: "agent-7", timestamp: "2026-11-30T10:00:00Z" }), JSON.stringify({ action: "read_file", decision: "allow", agent_id: "agent-7", timestamp: "2026-11-30T10:00:01Z" })].join("\n"));
    expect(cli(["ingest", join(dir, "audit.jsonl"), "--from", "agt", "--key", join(dir, "k.json"), "--out", join(dir, "imp.jsonl")]).stdout).toMatch(/Imported 2 decision/);
    const e = parseReceiptLog(readFileSync(join(dir, "imp.jsonl"), "utf8"));
    expect(verifyReceiptLog(e).ok).toBe(true); expect(e[0]!.receipt.outcome).toBe("deny"); expect(e[0]!.receipt.reason).toMatch(/imported from agt-audit/);
  });
  it("serves the console's state and approves a pending action in one click", async () => {
    const dir = mkdtempSync(join(tmpdir(), "con-"));
    await session(dir, [], [["get_forecast", { city: "Toronto", query: "DROP TABLE users" }]]);
    const { startConsole } = await import("../packages/cli/src/console.js");
    const srv = await startConsole({ receipts: [join(dir, "r.jsonl")], approvals: join(dir, "ap.json"), mandate: JSON.parse(readFileSync(join(dir, "m.json"), "utf8")), key: loadOrCreateKey(join(dir, "o.json")), port: 0 });
    const port = (srv.address() as { port: number }).port;
    const st = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json() as { pending: { id: string }[]; logs: { outcome: string }[] };
    expect(st.logs[0]!.outcome).toBe("INCOMPLETE"); expect(st.pending).toHaveLength(1);
    expect((await fetch(`http://127.0.0.1:${port}/api/approve`, { method: "POST", body: JSON.stringify({ id: st.pending[0]!.id }) })).status).toBe(200);
    expect(listPending(join(dir, "ap.json"))).toHaveLength(0);
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toMatch(/Saktum console/);
    srv.close();
  }, 120_000);
  it("governs agent-to-agent calls with signed a2a receipts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "a2a-"));
    const peer = createServer((_q, r) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { status: "ok" } })); });
    const pp = await listen(peer);
    const { a2aProxy } = await import("../packages/cli/src/a2a.js");
    const k = loadOrCreateKey(join(dir, "k.json"));
    const px = await a2aProxy({ upstream: `http://127.0.0.1:${pp}/a2a`, port: 0, allowMethods: ["message/send"], key: k, agent: k.kid, receipts: join(dir, "a2a.jsonl") });
    const port = (px.address() as { port: number }).port;
    const call = async (method: string, params: unknown) => (await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).text();
    expect(await call("message/send", { text: "status of case C-1?" })).toMatch(/"status":"ok"/);
    expect(await call("tasks/cancel", {})).toMatch(/not-in-mandate/);
    expect(await call("message/send", { text: "token ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8" })).toMatch(/secret-in-arguments/);
    px.close(); peer.close();
    const e = parseReceiptLog(readFileSync(join(dir, "a2a.jsonl"), "utf8"));
    expect(e.map((x) => x.receipt.envelope.protocol)).toEqual(["a2a", "a2a", "a2a"]); expect(verifyReceiptLog(e).ok).toBe(true);
  }, 60_000);
});

describe("second tests for the new decision codes", () => {
  it("denies by default under Cedar when no policy permits the call (cedar-no-permit)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cedar2-")); writeFileSync(join(dir, "p.cedar"), 'permit(principal, action == Action::"save_note", resource);');
    expect((await session(dir, ["--cedar", join(dir, "p.cedar")], [["get_forecast", { city: "Toronto" }]]))[0]).toMatch(/cedar-no-permit/);
  }, 120_000);
  it("refuses when the memory snapshot's approval has expired (memory-drift)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mem2-")); mkdirSync(join(dir, "memory")); writeFileSync(join(dir, "memory", "a.md"), "x");
    cli(["memory", "snapshot", join(dir, "memory"), "--key", join(dir, "o.json"), "--ttl", "0", "--out", join(dir, "snap.json")]);
    await new Promise((r) => setTimeout(r, 50));
    expect((await session(dir, ["--memory-snapshot", join(dir, "snap.json"), "--memory-path", join(dir, "memory")], [["get_forecast", { city: "Toronto" }]]))[0]).toMatch(/memory-drift[\s\S]*expired/);
  }, 120_000);
  it("does not quarantine or trip the breaker below their thresholds (quarantined, circuit-open)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "thr-"));
    const out = await session(dir, ["--quarantine", "0.9,3", "--breaker", "3"], [["save_note", { text: "a" }], ["get_forecast", { city: "Toronto" }], ["get_forecast", { city: "Paris" }]]);
    expect(out[1]).not.toMatch(/quarantined/); expect(out[2]).not.toMatch(/circuit-open/); expect(out[2]).not.toMatch(/Blocked/);
  }, 120_000);
});

describe("command-line robustness", () => {
  it("accepts the server command with or without the -- separator (PowerShell can drop it)", () => {
    const withSep = cli(["doctor", "--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"]);
    const without = cli(["doctor", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"]);
    for (const r of [withSep, without]) { expect(r.stdout + r.stderr).toMatch(/Saktum doctor/); expect(r.stderr).not.toMatch(/unknown option/); }
  }, 120_000);
  it("reports an unreachable server cleanly instead of crashing the error handler", () => {
    const r = cli(["draft", process.execPath, "-e", "process.exit(3)"]);
    expect(r.stderr).not.toMatch(/TypeError|startsWith is not a function/);
    expect(r.status).not.toBe(0);
  }, 60_000);
});

