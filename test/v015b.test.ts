// v0.15 (continued): signed reinstatement, enforcement report, handoff provenance, cluster limits.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, parseReceiptLog, reinstateMandate, revokeMandate } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[]) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000 });
const fixture = ["--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];

function agent(dir: string, name: string) {
  const o = loadOrCreateKey(join(dir, "owner.json")), a = loadOrCreateKey(join(dir, `${name}.json`));
  const m = createMandate({ agentId: a.kid, agentName: name, destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o);
  writeFileSync(join(dir, `${name}-m.json`), JSON.stringify(m)); return { o, m };
}
const run = async (dir: string, name: string, extra: string[], calls: Record<string, unknown>[]) => {
  const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, `${name}-m.json`), "--agent-key", join(dir, `${name}.json`), "--enforce", "--receipts", join(dir, `${name}.jsonl`), "--revocations", join(dir, "rev.json"), ...extra, ...fixture] });
  try { await s.listTools(); const out: string[] = []; for (const c of calls) out.push(JSON.stringify(await s.callTool("get_forecast", c))); return out; } finally { await s.close(); await new Promise((r) => setTimeout(r, 200)); }
};

describe("signed reinstatement after a stop", () => {
  it("keeps a revoked agent stopped until its owner reinstates it with a named approver and evidence", async () => {
    const dir = mkdtempSync(join(tmpdir(), "re-"));
    const { o, m } = agent(dir, "bot");
    revokeMandate(m, "investigation", join(dir, "rev.json"));
    expect((await run(dir, "bot", [], [{ city: "Toronto" }]))[0]).toMatch(/revoked/);
    expect(() => reinstateMandate(m, generateSigningKey(), "Mallory", "trust me", join(dir, "rev.json"))).toThrow(/owner or operator/);
    expect(() => reinstateMandate(m, o, "", "x", join(dir, "rev.json"))).toThrow(/named human approver/);
    reinstateMandate(m, o, "Dana (CISO)", "INC-4411 fixed and reviewed", join(dir, "rev.json"));
    expect((await run(dir, "bot", [], [{ city: "Toronto" }]))[0]).not.toMatch(/Blocked/);
    expect(cli(["receipts", "enforcement", join(dir, "bot.jsonl")]).stdout).toMatch(/1 decided before the action, which then ran[\s\S]*0 actions without a prior decision/);
  }, 120_000);
});

describe("multi-agent: handoff provenance and cluster limits", () => {
  it("records handoffs and follows them across agents' logs", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ho-"));
    agent(dir, "intake"); agent(dir, "refunds");
    await run(dir, "intake", [], [{ city: "Toronto" }]);
    const first = parseReceiptLog(readFileSync(join(dir, "intake.jsonl"), "utf8"))[0]!.entryHash;
    await run(dir, "refunds", ["--handoff-from", first], [{ city: "Paris" }]);
    expect(parseReceiptLog(readFileSync(join(dir, "refunds.jsonl"), "utf8"))[0]!.result.handoffFrom).toBe(first);
    expect(cli(["receipts", "trace", first, join(dir, "intake.jsonl"), join(dir, "refunds.jsonl")]).stdout).toMatch(/handed to/);
  }, 120_000);
  it("enforces a limit shared by several agents", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cl-"));
    agent(dir, "a1"); agent(dir, "a2");
    writeFileSync(join(dir, "b.json"), JSON.stringify({ get_forecast: { bindings: { day: "support.amount" } } }));
    writeFileSync(join(dir, "cluster.json"), JSON.stringify({ id: "refund-desk", file: join(dir, "cluster.jsonl"), limits: [{ field: "support.amount", max: 5, label: "the refund desk's daily total" }] }));
    const extra = ["--bindings", join(dir, "b.json"), "--cluster", join(dir, "cluster.json")];
    expect((await run(dir, "a1", extra, [{ city: "Toronto", day: 3 }]))[0]).not.toMatch(/Blocked/);
    const second = (await run(dir, "a2", extra, [{ city: "Paris", day: 3 }]))[0];
    expect(second).toMatch(/cluster-limit[\s\S]*the refund desk's daily total would reach 6 \(limit 5, already used 3/);
  }, 120_000);
});
