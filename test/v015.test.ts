// v0.15 "Guardian-grade": on-behalf-of credentials, steering guidance and self-correction, signed policies,
// deployment gate, evidence packages.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, gateAgent, intersectScopes, issueCredential, organisationRoot, parseReceiptLog, signPolicy, verifyPolicy } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [...self, ...args], { cwd: root, encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
const later = new Date(Date.now() + 3600_000).toISOString();

describe("permissions follow the person (on-behalf-of)", () => {
  it("intersects the agent's and the user's scopes", () => {
    expect(intersectScopes({ tools: ["a", "b"], where: { "legal.case_id": ["1", "2"] } }, { tools: ["b", "c"], where: { "legal.case_id": ["2", "3"] } })).toEqual({ tools: ["b"], where: { "legal.case_id": ["2"] } });
  });
  it("never lets an agent exceed the user it acts for, guides it, and records self-correction", async () => {
    const dir = mkdtempSync(join(tmpdir(), "obo-"));
    const o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json")), u = generateSigningKey();
    const org = organisationRoot({ name: "Maple Path", expires: "2099-01-01" }, o);
    writeFileSync(join(dir, "agent.json"), JSON.stringify(issueCredential(org, o, { type: "agent", id: a.kid, name: "Docs", expires: later, tools: ["get_forecast", "save_note"] })));
    writeFileSync(join(dir, "user.json"), JSON.stringify(issueCredential(org, o, { type: "member", id: u.kid, name: "Paralegal Pat", expires: "2098-01-01", tools: ["get_forecast"] })));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "Docs", destructive: false, expires: "2099-01-01", tools: ["get_forecast", "save_note"] }, o)));
    const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--credential", join(dir, "agent.json"), "--on-behalf-of", join(dir, "user.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"] });
    try {
      await s.listTools();
      const refused = await s.callTool("save_note", { text: "x" }) as { kind: string; meta?: unknown; content?: unknown; raw?: unknown };
      const txt = JSON.stringify(refused);
      expect(txt).toMatch(/outside-user-permissions/);
      expect(txt).toMatch(/Paralegal Pat's permissions/);
      expect(JSON.stringify(await s.callTool("get_forecast", { city: "Toronto" }))).not.toMatch(/Blocked/);
    } finally { await s.close(); }
    await new Promise((r) => setTimeout(r, 300));
    const e = parseReceiptLog(readFileSync(join(dir, "r.jsonl"), "utf8"));
    expect(e[0]!.result.onBehalfOf).toBe("Paralegal Pat");
    expect(e[1]!.result.flags).toContain("self-corrected");
  }, 120_000);
});

describe("signed, change-controlled policies", () => {
  it("requires approvers' signatures on the exact policy text, with a two-person option", () => {
    const k1 = generateSigningKey(), k2 = generateSigningKey(), text = "maxRiskTier: R3\n";
    expect(verifyPolicy(text, [signPolicy(text, k1)], { approvers: [k1.kid, k2.kid], min: 2 }).ok).toBe(false);
    expect(verifyPolicy(text, [signPolicy(text, k1), signPolicy(text, k2)], { approvers: [k1.kid, k2.kid], min: 2 }).ok).toBe(true);
    expect(verifyPolicy("maxRiskTier: R4\n", [signPolicy(text, k1)]).reason).toMatch(/changed after signing/);
  });
  it("is enforced by fleet: a tampered policy is refused", () => {
    const dir = mkdtempSync(join(tmpdir(), "pol-"));
    const pf = join(dir, "saktum-policy.yaml"); writeFileSync(pf, "maxRiskTier: R3\n");
    expect(cli(["policy", "sign", pf, "--key", join(dir, "k.json")]).status).toBe(0);
    expect(cli(["policy", "verify", pf]).stdout).toMatch(/approved by 1 approver/);
    writeFileSync(join(dir, "setup.json"), JSON.stringify({ machine: "m1", generatedAt: "2026-12-01T00:00:00Z", clients: [], servers: [] }));
    expect(cli(["fleet", join(dir, "setup.json"), "--policy", pf]).status).not.toBe(1 + 99);
    writeFileSync(pf, "maxRiskTier: R4\n");
    const r = cli(["fleet", join(dir, "setup.json"), "--policy", pf]);
    expect(r.stdout + r.stderr).toMatch(/Refusing the policy[\s\S]*changed after signing/);
  });
});

describe("deployment gate and evidence package", () => {
  it("fails agents without an operator or with risky tiers lacking controls", () => {
    expect(gateAgent({ name: "x", owner: "o", operator: "", valid: true, revoked: false, riskTier: "R1", maturity: "A2 Accountable" })).toContain("no operator countersignature");
    expect(gateAgent({ name: "x", owner: "o", operator: "IT", valid: true, revoked: false, riskTier: "R4", maturity: "A2 Accountable" }).join()).toMatch(/risk R4 without approvals/);
    expect(gateAgent({ name: "x", owner: "o", operator: "IT", valid: true, revoked: false, riskTier: "R4", maturity: "A4 Explained" })).toEqual([]);
  });
  it("writes a complete evidence package with an index page", () => {
    const dir = mkdtempSync(join(tmpdir(), "pkg-"));
    const o = generateSigningKey(), a = generateSigningKey();
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "Bot", destructive: false, expires: "2099-01-01" }, o)));
    const out = cli(["evidence", "--package", join(dir, "pkg"), "--agents-dir", dir]).stdout;
    expect(out).toMatch(/agents.json: 1 agent\(s\); deployment gate failed for 1/);
    expect(existsSync(join(dir, "pkg", "index.html")) && existsSync(join(dir, "pkg", "frameworks.md"))).toBe(true);
    expect(cli(["agents", "scan", dir, "--gate"]).status).toBe(1);
  });
});
