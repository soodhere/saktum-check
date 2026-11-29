// v0.14: resource-scoped credentials (attribute-based), required fields per action class, supervised review
// sampling, the legal vocabulary and story.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, decideIntent, issueCredential, organisationRoot, verifyChain, type Credential } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey, signDocument } from "@saktum/sign";
import { connect } from "@saktum/transports";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const later = new Date(Date.now() + 3600_000).toISOString();

describe("resource-scoped credentials", () => {
  const orgK = generateSigningKey(), memK = generateSigningKey(), agK = generateSigningKey();
  const org = organisationRoot({ name: "Maple Path", expires: "2099-01-01" }, orgK);
  const lawyer = issueCredential(org, orgK, { type: "member", id: memK.kid, name: "Lawyer", expires: "2098-01-01", where: { "legal.case_id": ["C-7731", "C-7732"] } });
  it("narrows resources down the chain and rejects widening", () => {
    const agent = issueCredential(lawyer, memK, { type: "agent", id: agK.kid, name: "Docs", expires: later, where: { "legal.case_id": ["C-7731"] } });
    expect(verifyChain(agent)).toMatchObject({ valid: true, where: { "legal.case_id": ["C-7731"] } });
    expect(() => issueCredential(lawyer, memK, { type: "agent", id: agK.kid, name: "X", expires: later, where: { "legal.case_id": ["C-9120"] } })).toThrow(/only grant legal.case_id/);
    const forged = { ...(signDocument({ credentialFormat: "0.1", type: "agent", subject: { id: agK.kid, name: "Wide" }, issuer: { id: memK.kid, name: "Lawyer" }, scope: { where: { "legal.case_id": ["C-9120"] } }, issuedAt: "2026-12-01", expires: later, id: "cred_f" }, memK) as Credential), chain: [{ ...org, chain: undefined }, { ...lawyer, chain: undefined }] } as Credential;
    expect(verifyChain(forged).reason).toMatch(/reaches beyond its issuer's legal.case_id/);
  });
  it("is enforced by the proxy on bound arguments", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rs-"));
    const o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    const root2 = organisationRoot({ name: "Maple Path", expires: "2099-01-01" }, o);
    writeFileSync(join(dir, "cred.json"), JSON.stringify(issueCredential(root2, o, { type: "agent", id: a.kid, name: "Docs", expires: later, where: { "legal.case_id": ["Toronto"] } })));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "Docs", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
    writeFileSync(join(dir, "b.json"), JSON.stringify({ get_forecast: { bindings: { city: "legal.case_id" } } }));
    const s = await connect({ kind: "stdio", command: process.execPath, args: [...self, "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--credential", join(dir, "cred.json"), "--bindings", join(dir, "b.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"] });
    try {
      await s.listTools();
      expect(JSON.stringify(await s.callTool("get_forecast", { city: "Toronto" }))).not.toMatch(/Blocked/);
      expect(JSON.stringify(await s.callTool("get_forecast", { city: "Paris" }))).toMatch(/outside-credential-scope/);
    } finally { await s.close(); }
  }, 120_000);
});

describe("required fields per action class", () => {
  it("requires a citation on client messages only", () => {
    const k = generateSigningKey(), ag = generateSigningKey();
    const m = createMandate({ agentId: ag.kid, agentName: "L", destructive: false, expires: "2099-01-01", purpose: "x", actions: [{ cls: "communicate", autonomy: "act" }, { cls: "search", autonomy: "act" }], rules: [{ field: "legal.citation", op: "present", actions: ["communicate"] }], review: { sample: 0.2 } } as never, k);
    const send = { name: "send_client_message", _meta: { "io.saktum/action": "communicate", "io.saktum/bindings": { citation: "legal.citation", case_id: "legal.case_id" } } };
    expect(decideIntent(m as never, send as never, { case_id: "C-1" }).code).toBe("rule-violated");
    expect(decideIntent(m as never, send as never, { case_id: "C-1", citation: "rule pack ee-2026.11" }).allow).toBe(true);
    expect(decideIntent(m as never, { name: "read_case_document", _meta: { "io.saktum/action": "search", "io.saktum/bindings": { case_id: "legal.case_id" } } } as never, { case_id: "C-1" }).allow).toBe(true);
    expect((m as { review?: { sample: number } }).review?.sample).toBe(0.2);
  });
});

describe("saktum demo --story legal", () => {
  it("keeps the agent to its case, requires citations, waits for the lawyer, and samples changes for review", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "lg-")), "d");
    const run = spawnSync(process.execPath, [...self, "demo", "--story", "legal", "--out", dir], { cwd: root, encoding: "utf8", timeout: process.platform === "win32" ? 600_000 : 200_000 }); const out = run.stdout; if (run.status !== 0 || run.stderr) console.error("demo stderr:", run.stderr);
    for (const s of ["only its assigned case (got C-9120)", "every client message cites its source", "asks before communicate", "sends the approved message: approved by you, once"]) expect(out).toContain(s);
    const q = spawnSync(process.execPath, [...self, "receipts", "review", join(dir, "legal-receipts.jsonl")], { cwd: root, encoding: "utf8" }).stdout;
    expect(q).toMatch(/update_profile_field[\s\S]*1 action\(s\) sampled for review/);
  }, process.platform === "win32" ? 600_000 : 200_000);
});
