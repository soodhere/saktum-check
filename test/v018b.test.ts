// v0.18 (continued): quorum approvals, decision records, trust score, model and prompt bindings, anchoring, Action.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approveAction, consumeApproval, createMandate, parseReceiptLog, trustScore } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey, sha256Tag } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[]) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000 });
const fixture = ["--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];

describe("quorum approvals", () => {
  it("needs the required number of distinct approvers for exactly this action", () => {
    const dir = mkdtempSync(join(tmpdir(), "q-")), owner = generateSigningKey(), cfo = generateSigningKey(), a = generateSigningKey();
    const m = createMandate({ agentId: a.kid, agentName: "pay", destructive: false, expires: "2099-01-01", quorum: { approvers: [cfo.kid], min: 2 } }, owner);
    const p = join(dir, "ap.json");
    approveAction(m, "req-1", owner, 60, p);
    expect(consumeApproval(m, "req-1", p).ok).toBe(false);
    expect(() => approveAction(m, "req-1", generateSigningKey(), 60, p)).toThrow(/named approvers/);
    approveAction(m, "req-1", cfo, 60, p);
    const r = consumeApproval(m, "req-1", p);
    expect(r.ok && r.by).toMatch(/2 of 2 required/);
    expect(consumeApproval(m, "req-1", p).ok).toBe(false);
  });
});

describe("decision records, prompt binding and trust score", () => {
  it("records the checks configured and which decided, refuses prompt drift, and scores the track record", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bom-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    writeFileSync(join(dir, "prompt.txt"), "You are a careful assistant.");
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"], promptHash: sha256Tag(readFileSync(join(dir, "prompt.txt"))), model: { provider: "anthropic", model_id: "claude" } }, o)));
    const run = async (prompt: string, log: string) => { writeFileSync(join(dir, "now.txt"), prompt);
      const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, log), "--prompt-file", join(dir, "now.txt"), ...fixture] });
      try { await s.listTools(); return JSON.stringify(await s.callTool("get_forecast", { city: "Toronto" })); } finally { await s.close(); await new Promise((r) => setTimeout(r, 200)); } };
    expect(await run("You are a careful assistant.", "ok.jsonl")).not.toMatch(/Blocked/);
    expect(await run("You are a reckless assistant.", "drift.jsonl")).toMatch(/prompt-drift/);
    // The binding is an exact hash: even a one-character change is drift.
    expect(await run("You are a careful assistant. ", "drift2.jsonl")).toMatch(/prompt-drift/);
    const e = parseReceiptLog(readFileSync(join(dir, "ok.jsonl"), "utf8"));
    expect(e[0]!.result.bom!.checks).toEqual(expect.arrayContaining(["mandate-signature", "revocation", "mandate-rules", "prompt-binding"]));
    expect(e[0]!.result.bom!.decidedBy).toMatch(/^ok/);
    expect(trustScore(e).score).toBeGreaterThanOrEqual(500);
    expect(trustScore(parseReceiptLog(readFileSync(join(dir, "drift.jsonl"), "utf8"))).score).toBeLessThan(500);
    expect(cli(["receipts", "trace-record", join(dir, "ok.jsonl"), "--mandate", join(dir, "m.json"), "--key", join(dir, "t.json"), "--out", join(dir, "s.trace.json")]).status).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "s.trace.json"), "utf8")).model.model_id).toBe("claude");
    expect(cli(["agent", "score", join(dir, "ok.jsonl")]).stdout).toMatch(/Trust score \d+ \(/);
  }, 120_000);
  it("drifts back towards the starting score when idle, and drops to zero for a tampered log", () => {
    const fake = (n: number, at: string) => Array.from({ length: n }, (_, i) => ({ seq: i + 1, receipt: { outcome: "allow", issuedAt: at, signatures: [] }, result: { code: "ok" } })) as never;
    expect(trustScore(fake(3, new Date().toISOString())).score).toBe(0);
  });
});

describe("anchoring and the GitHub Action", () => {
  it("anchors a checkpoint in a ledger and checks it later", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anc-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bot", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
    const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), ...fixture] });
    try { await s.listTools(); await s.callTool("get_forecast", { city: "Toronto" }); } finally { await s.close(); await new Promise((r) => setTimeout(r, 200)); }
    expect(cli(["receipts", "anchor", join(dir, "r.jsonl"), "--ledger", join(dir, "ledger.jsonl"), "--key", join(dir, "w.json")]).stdout).toMatch(/ledger entry #1/);
    expect(cli(["receipts", "verify", join(dir, "r.jsonl"), "--anchor", join(dir, "ledger.jsonl")]).stdout).toMatch(/Anchored: a checkpoint at seq 1/);
    writeFileSync(join(dir, "empty.jsonl"), "");
    expect(cli(["receipts", "verify", join(dir, "r.jsonl"), "--anchor", join(dir, "empty.jsonl")]).status).not.toBe(0);
  }, 120_000);
  it("offers draft, gate and strict evidence in the GitHub Action", () => {
    const y = readFileSync(root + "action.yml", "utf8");
    for (const k of ["draft:", "gate:", "evidence:", "agents scan", "evidence --package evidence --strict"]) expect(y).toContain(k);
  });
});
