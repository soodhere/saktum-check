// v0.18: honest verification with pinned trust, TRACE records, countersignatures, OWASP ASI crosswalk, look-alike
// packages, toxic flows, circuit breaker, bounded bridge input, strict evidence, coding-agent plugin, reference.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicKey, verify as edVerify } from "node:crypto";
import { canonicalize } from "@saktum/sign";
import { createMandate, crosswalk, lookalikeOf, outcomeOf, parseReceiptLog, traceRecord } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[]) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000 });
const fixture = ["--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];

async function session(dir: string, extra: string[], calls: [string, Record<string, unknown>][]) {
  const o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
  writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
  const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--revocations", join(dir, "rev.json"), ...extra, ...fixture] });
  try { await s.listTools(); const out: string[] = []; for (const [t, a2] of calls) out.push(JSON.stringify(await s.callTool(t, a2))); return { out, agent: a.kid }; } finally { await s.close(); await new Promise((r) => setTimeout(r, 200)); }
}

describe("honest verification outcomes", () => {
  it("distinguishes verified, incomplete, untrusted and tampered", async () => {
    expect(outcomeOf(true, ["k"], { keys: ["k"] })).toBe("VERIFIED");
    expect(outcomeOf(true, ["k"])).toBe("INCOMPLETE");
    expect(outcomeOf(true, ["k"], { keys: ["other"] })).toBe("UNVERIFIABLE");
    expect(outcomeOf(false, ["k"], { keys: ["k"] })).toBe("TAMPERED");
    const dir = mkdtempSync(join(tmpdir(), "trust-"));
    const { agent } = await session(dir, [], [["get_forecast", { city: "Toronto" }]]);
    const log = join(dir, "r.jsonl");
    const signer = parseReceiptLog(readFileSync(log, "utf8"))[0]!.receipt.signatures[0] as { kid: string };
    writeFileSync(join(dir, "t.json"), JSON.stringify({ keys: [signer.kid] })); writeFileSync(join(dir, "u.json"), JSON.stringify({ keys: [agent + "x"] }));
    expect(cli(["receipts", "verify", log]).stdout).toMatch(/Outcome: INCOMPLETE/);
    expect(cli(["receipts", "verify", log, "--trust", join(dir, "t.json")]).status).toBe(0);
    expect(cli(["receipts", "verify", log, "--trust", join(dir, "u.json")]).status).toBe(20);
    writeFileSync(log, readFileSync(log, "utf8").replace("get_forecast", "get_f0recast"));
    expect(cli(["receipts", "verify", log, "--trust", join(dir, "t.json")]).status).toBe(30);
  }, 120_000);
  it("checks any signed document with verify-doc", () => {
    const dir = mkdtempSync(join(tmpdir(), "vdoc-")), k = generateSigningKey();
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: k.kid, agentName: "x", destructive: false, expires: "2099-01-01" }, k)));
    writeFileSync(join(dir, "t.json"), JSON.stringify({ keys: [k.kid] }));
    expect(cli(["verify-doc", join(dir, "m.json"), "--trust", join(dir, "t.json")]).stdout).toMatch(/Outcome: VERIFIED/);
  });
});

describe("evidence counterparties and standards can check", () => {
  it("countersignatures are required and checked against the log's history", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-"));
    await session(dir, [], [["get_forecast", { city: "Toronto" }]]);
    const log = join(dir, "r.jsonl"), w = generateSigningKey();
    writeFileSync(join(dir, "w.json"), JSON.stringify(w.privateKey.export({ format: "jwk" })));
    expect(cli(["receipts", "verify", log, "--require-countersign", "did:key:zMissing"]).stdout).toMatch(/Missing countersignature/);
    const c = cli(["receipts", "countersign", log, "--key", join(dir, "witness.json")]); expect(c.status).toBe(0);
    const kid = (JSON.parse(readFileSync(`${log}.countersign.json`, "utf8")) as { signature: { kid: string } }[])[0]!.signature.kid;
    expect(cli(["receipts", "verify", log, "--require-countersign", kid]).stdout).toMatch(/Countersigned by 1 required party/);
  }, 120_000);
  it("emits a TRACE record in TRACE's signing format, and refuses to invent a model", async () => {
    const dir = mkdtempSync(join(tmpdir(), "trace-"));
    await session(dir, [], [["get_forecast", { city: "Toronto" }], ["get_forecast", { city: "Paris" }]]);
    const entries = parseReceiptLog(readFileSync(join(dir, "r.jsonl"), "utf8")), k = generateSigningKey();
    expect(() => traceRecord(entries, { policyDigest: "sha256:" + "a".repeat(64), artifactDigest: "sha256:" + "b".repeat(64), engine: "t" }, k)).toThrow(/model's identity/);
    const rec = traceRecord(entries, { model: { provider: "anthropic", model_id: "claude" }, policyDigest: "sha256:" + "a".repeat(64), artifactDigest: "sha256:" + "b".repeat(64), engine: "t" }, k) as Record<string, unknown> & { signature: string; cnf: { jwk: { x: string } } };
    expect(rec.eat_profile).toBe("tag:agentrust-io.com,2026:trace-v0.2");
    expect((rec.tool_transcript as { call_count: number }).call_count).toBe(2);
    expect((rec.runtime as { platform: string }).platform).toBe("software-only");
    const { signature, ...body } = rec;
    const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: rec.cnf.jwk.x }, format: "jwk" });
    expect(edVerify(null, Buffer.from(canonicalize(body)), pub, Buffer.from(signature, "base64url"))).toBe(true);
  }, 120_000);
  it("maps all ten OWASP Agentic risks honestly, with ASI04 covered and traceability as an extension", () => {
    const f = crosswalk("owasp-asi")[0]!;
    expect(f.items.filter((i) => /^ASI\d\d$/.test(i.ref))).toHaveLength(10);
    expect(f.items.find((i) => i.ref === "ASI04")!.coverage).toBe("covered");
    expect(f.items.find((i) => i.ref === "ASI06")!.coverage).toBe("partial");
    expect(f.items.some((i) => i.ref === "EXT-TRACE")).toBe(true);
  });
});

describe("supply chain and runtime protections", () => {
  it("flags look-alike package names but not the real ones", () => {
    expect(lookalikeOf("@modelcontextprotocol/server-memroy")).toBe("@modelcontextprotocol/server-memory");
    expect(lookalikeOf("@evil/server-memory")).toBe("@modelcontextprotocol/server-memory");
    expect(lookalikeOf("@modelcontextprotocol/server-memory")).toBeUndefined();
    expect(lookalikeOf("my-own-weather-tool")).toBeUndefined();
  });
  it("refuses a toxic flow later in the same session", async () => {
    const dir = mkdtempSync(join(tmpdir(), "flow-"));
    writeFileSync(join(dir, "f.json"), JSON.stringify([{ after: { tools: ["get_forecast"] }, refuse: ["get_forecast"], reason: "after reading the forecast, no second read here" }]));
    const { out } = await session(dir, ["--flows", join(dir, "f.json")], [["get_forecast", { city: "Toronto" }], ["get_forecast", { city: "Paris" }]]);
    expect(out[0]).not.toMatch(/Blocked/); expect(out[1]).toMatch(/toxic-flow/);
  }, 120_000);
  it("trips the circuit breaker and revokes the agent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brk-"));
    const { out } = await session(dir, ["--breaker", "2"], [["save_note", { text: "a" }], ["save_note", { text: "b" }], ["get_forecast", { city: "Toronto" }]]);
    expect(out[2]).toMatch(/circuit-open|revoked/);
    expect(readFileSync(join(dir, "rev.json"), "utf8")).toMatch(/circuit breaker/);
  }, 120_000);
  it("refuses compressed upstream replies in the bridge", async () => {
    const srv = createServer((_q, r) => { r.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip" }); r.end("x"); });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", () => ok()));
    const port = (srv.address() as { port: number }).port;
    // Asynchronous spawn: the fake server lives in this process and must keep serving while the bridge runs.
    const { spawn } = await import("node:child_process");
    const cp = spawn(process.execPath, [...self, "bridge", `http://127.0.0.1:${port}/mcp`], { cwd: root });
    let out = ""; cp.stdout.on("data", (d) => (out += d));
    cp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n");
    for (let i = 0; i < 100 && !/compressed reply/.test(out); i++) await new Promise((r) => setTimeout(r, 200));
    cp.kill(); srv.close();
    expect(out).toMatch(/compressed reply/);
  }, 60_000);
});

describe("evidence, plugin and reference", () => {
  it("fails strict evidence when the deployment gate fails", () => {
    const dir = mkdtempSync(join(tmpdir(), "strict-")), o = generateSigningKey(), a = generateSigningKey();
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "Bot", destructive: false, expires: "2099-01-01" }, o)));
    const r = cli(["evidence", "--package", join(dir, "pkg"), "--agents-dir", dir, "--strict"]);
    expect(r.status).toBe(1);
    expect(readFileSync(join(dir, "pkg", "index.html"), "utf8")).toMatch(/What it does not prove/);
  });
  it("ships a valid Claude Code plugin and an up-to-date reference", () => {
    for (const f of ["plugin/.claude-plugin/plugin.json", "plugin/.mcp.json", ".claude-plugin/marketplace.json"]) expect(() => JSON.parse(readFileSync(root + f, "utf8"))).not.toThrow();
    expect(readFileSync(root + "plugin/skills/saktum/SKILL.md", "utf8")).toMatch(/^---\nname: saktum/);
    const live = JSON.parse(cli(["reference"]).stdout) as { commands: { name: string; commands: { name: string }[] }[] };
    expect(live.commands.find((c) => c.name === "receipts")!.commands.map((c) => c.name)).toContain("trace-record");
    expect(existsSync(root + "docs/saktum-reference.json")).toBe(true);
    const saved = JSON.parse(readFileSync(root + "docs/saktum-reference.json", "utf8")) as { commands: unknown };
    expect(saved.commands).toEqual(live.commands);
  });
});
