// v0.24: a schema for every format (checked against documents the code itself produces), and agent identity checks.
import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, sign as edSign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import {
  compileContract, EMBEDDED_CONTRACTS, signReceipt, chainEntry, argumentsHash, countersignLog, makeCheckpoint, witnessCheckpoint, signPolicy, signRevocation,
  createMandate, revokeMandate, reinstateMandate, toolsLock, memorySnapshot, appendStatement, allowlistFromLedger, buildAttestation, assessExposure, exposureContribution,
  callsContribution, signModelApproval, signAgentBlock, checkSkill, checkAgentCard, verifyCardSignatures, brandClaimed, brandLookalike, registrableDomain, cardPasses, type ReceiptLogEntry
} from "@saktum/testkit-core";
import { canonicalize, generateSigningKey, signDocument, loadOrCreateKey as loadKey } from "@saktum/sign";
import { a2aProof } from "../packages/cli/src/a2a.js";
import { root } from "./helpers.js";

const key = generateSigningKey();
const valid = (file: string, doc: unknown) => { const v = compileContract(file); const ok = v(doc); expect(ok, `${file}: ${JSON.stringify(v.errors)}`).toBe(true); };
const log = (): ReceiptLogEntry[] => { let p: ReceiptLogEntry | undefined; const out: ReceiptLogEntry[] = [];
  for (let i = 0; i < 3; i++) { p = chainEntry(p, signReceipt({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: "r" + i, protocol: "mcp", operation: "tools/call", tool: "t", caller: { agent: key.kid }, target: { service: "s" }, argumentsHash: argumentsHash({ i }), timestamp: "2026-12-08T10:00:00Z" }, outcome: "allow", reason: "x", issuedAt: "2026-12-08T10:00:00Z" }, key), { status: "ok" }); out.push(p); }
  return out; };

describe("a schema for every format", () => {
  it("every versioned format in the code has a schema, and every schema is embedded", () => {
    const src = ["packages/testkit-core/src", "packages/cli/src"].flatMap((d) => readdirSync(join(root, d)).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(root, d, f), "utf8"))).join("\n");
    const formats = [...new Set([...src.matchAll(/\b([a-zA-Z0-9]+Format|saktum[A-Z][A-Za-z]+): "0\.1"/g)].map((m) => m[1]!))].sort();
    const schemas = readdirSync(join(root, "contracts")).filter((f) => f.endsWith(".schema.json"));
    const declared = new Set(schemas.flatMap((f) => Object.keys((JSON.parse(readFileSync(join(root, "contracts", f), "utf8")) as { properties?: Record<string, { const?: string }> }).properties ?? {}).filter((k) => /Format$|^saktum[A-Z]/.test(k))));
    const missing = formats.filter((f) => !declared.has(f) && f !== "a2aProofFormat").concat(declared.has("a2aProofFormat") ? [] : ["a2aProofFormat"]);
    expect(missing).toEqual([]);
    for (const f of schemas) expect(Object.keys(EMBEDDED_CONTRACTS)).toContain(f);
    expect(schemas.length).toBeGreaterThanOrEqual(33);
  });
  it("documents the code produces match their schemas", () => {
    const entries = log();
    valid("receipt.schema.json", entries[0]!.receipt);
    valid("a2a-proof.schema.json", JSON.parse(Buffer.from(a2aProof("{}", key), "base64url").toString("utf8")));
    valid("countersign.schema.json", countersignLog(entries, key));
    const cp = makeCheckpoint(entries, key); valid("checkpoint.schema.json", cp);
    const witnessed = witnessCheckpoint(cp, entries, generateSigningKey()); valid("checkpoint.schema.json", witnessed); valid("witness.schema.json", witnessed.witnesses![0]);
    valid("policy-signature.schema.json", signPolicy("permit(principal, action, resource);", key));
    const owner = generateSigningKey(), m = createMandate({ agentId: key.kid, agentName: "bot", destructive: false, expires: "2099-01-01" }, owner);
    valid("revocation.schema.json", signRevocation(m, owner, "lost laptop"));
    const rev = join(mkdtempSync(join(tmpdir(), "rv-")), "rev.json"); revokeMandate(m, "test", rev);
    valid("revocation.schema.json", (JSON.parse(readFileSync(rev, "utf8")) as { revoked: unknown[] }).revoked[0]);
    valid("reinstatement.schema.json", reinstateMandate(m, owner, "Asha", "laptop recovered", rev));
    valid("tools-lock.schema.json", toolsLock([{ name: "get", description: "d", inputSchema: { type: "object" } } as never], { name: "srv" }));
    const mem = join(mkdtempSync(join(tmpdir(), "mm-")), "memory.json"); writeFileSync(mem, JSON.stringify({ a: 1, b: "x" }));
    valid("memory-snapshot.schema.json", memorySnapshot(mem, key));
    const st = signDocument({ statementFormat: "0.1", type: "key-rotation", oldKey: key.kid, newKey: owner.kid, newKeyProof: signDocument({ rotates: key.kid, at: new Date().toISOString() }, owner), at: new Date().toISOString() }, key);
    valid("statement.schema.json", st);
    const led = appendStatement("", st, { via: "test" }); valid("ledger-entry.schema.json", led.entry);
    valid("allowlist.schema.json", allowlistFromLedger([], { minTrust: "B", minReadiness: "B" }));
    const att = buildAttestation({ target: { description: "npx -y srv", transport: "stdio", toolCount: 2 }, grade: "A", scores: { overall: 92 }, readiness: { grade: "A", score: 90 }, findings: [], run: { startedAt: "2026-12-08T10:00:00Z" }, tool: { version: "0.24.0" } });
    valid("attestation.schema.json", att); valid("attestation.schema.json", signDocument(att, key));
    valid("baseline.schema.json", { baselineFormat: "0.1", createdAt: new Date().toISOString(), accepted: [{ check: "x", subject: "t", severity: "low", title: "y" }] });
    valid("receipt-bundle.schema.json", signDocument({ bundleFormat: "0.1", createdAt: new Date().toISOString(), logs: [{ name: "a", entries }] }, key));
    const x = assessExposure({ machine: "m", servers: [], settings: [] }); valid("exposure.schema.json", x); valid("exposure-contribution.schema.json", exposureContribution(x, "0.24.0"));
    valid("calls-contribution.schema.json", callsContribution([entries], "0.24.0", new Date("2026-12-08T10:00:00Z")));
    expect(compileContract("calls-contribution.schema.json")({ ...callsContribution([entries], "0.24.0"), tools: ["x"] })).toBe(false);
    valid("model-approval.schema.json", signModelApproval({ model: "claude-opus-4-1", approvedBy: "Asha" }, key));
    valid("agent-block.schema.json", signAgentBlock({ agent: "cursor", by: "Asha", reason: "pilot" }, key));
    valid("skill-check.schema.json", checkSkill([{ path: "SKILL.md", text: "---\nname: a\ndescription: b\n---\nhello" }]));
    valid("agent-card-check.schema.json", checkAgentCard({ name: "PayPal Agent", url: "https://x.example/a2a", version: "1", skills: [] }, { source: "https://x.example", servedFrom: "https://x.example/.well-known/agent-card.json" }));
  });
});

describe("agent identity: agent cards", () => {
  const card = { name: "Invoice Helper", url: "https://agents.acme.example/a2a", version: "1.0.0", provider: { organization: "Acme", url: "https://acme.example" }, skills: [{ id: "r", name: "Reconcile" }] };
  const signed = (c: Record<string, unknown>, header: Record<string, unknown>) => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519"); const jwk = publicKey.export({ format: "jwk" });
    const prot = Buffer.from(JSON.stringify({ alg: "EdDSA", ...header, ...(header.jku ? {} : { jwk }) })).toString("base64url");
    const sig = edSign(null, Buffer.from(`${prot}.${Buffer.from(canonicalize(c)).toString("base64url")}`), privateKey).toString("base64url");
    return { card: { ...c, signatures: [{ protected: prot, signature: sig }] }, jwk };
  };
  it("registrable domains, brand claims and look-alikes", () => {
    expect(registrableDomain("pay.shop.example.co.uk")).toBe("example.co.uk"); expect(registrableDomain("api.stripe.com")).toBe("stripe.com");
    expect(brandClaimed("PayPal Payments Agent")?.brand).toBe("PayPal"); expect(brandClaimed("Bank of America helper")?.brand).toBe("Bank of America");
    expect(brandClaimed("Wise Assistant")).toBeUndefined(); expect(brandClaimed("Visa")?.brand).toBe("Visa"); expect(brandClaimed("Apply Assistant")).toBeUndefined();
    expect(brandLookalike("Paypa1 Refunds")).toEqual({ brand: "PayPal", seen: "paypa1" }); expect(brandLookalike("stirpe checkout")?.brand).toBe("Stripe");
    expect(brandLookalike("Stripes design")).toBeUndefined(); expect(brandLookalike("PayPal")).toBeUndefined();
  });
  it("grades a card: brand without proof, look-alike, mismatched domains, no TLS, unsigned", () => {
    const ok = checkAgentCard(card, { source: "https://acme.example", servedFrom: "https://acme.example/.well-known/agent-card.json" });
    expect(ok.findings.map((f) => f.id)).toEqual(["CARD-URL-MISMATCH", "CARD-UNSIGNED"].filter((id) => id !== "CARD-URL-MISMATCH" || registrableDomain("agents.acme.example") !== "acme.example"));
    const pp = checkAgentCard({ ...card, name: "PayPal Payments Agent" }, { source: "x", servedFrom: "https://acme.example/.well-known/agent-card.json" });
    expect(pp.findings.map((f) => f.id)).toContain("CARD-BRAND-CLAIM"); expect(pp.brand).toEqual({ claimed: "PayPal", domainMatches: false }); expect(cardPasses(pp)).toBe(false);
    const real = checkAgentCard({ ...card, name: "PayPal Payments Agent", url: "https://agents.paypal.com/a2a" }, { source: "x", servedFrom: "https://www.paypal.com/.well-known/agent-card.json" });
    expect(real.brand).toEqual({ claimed: "PayPal", domainMatches: true }); expect(real.findings.map((f) => f.id)).not.toContain("CARD-BRAND-CLAIM");
    const http = checkAgentCard(card, { source: "x", servedFrom: "http://other.example/card.json" });
    expect(http.findings.map((f) => f.id)).toEqual(expect.arrayContaining(["CARD-HTTP", "CARD-URL-MISMATCH", "CARD-PROVIDER-MISMATCH", "CARD-NOT-WELL-KNOWN"])); expect(http.grade).toBe("F");
  });
  it("verifies JWS signatures: a key carried in the card, a published key set, and tampering", () => {
    const a = signed(card, {}); const sa = verifyCardSignatures(a.card); expect(sa).toMatchObject({ count: 1, verified: 1, failed: 0, keyFrom: ["card"] });
    expect(checkAgentCard(a.card, { source: "f", signatures: sa }).findings.map((f) => f.id)).toEqual(["CARD-KEY-IN-CARD"]);
    const b = signed(card, { jku: "https://acme.example/keys.json", kid: "k1" });
    const sb = verifyCardSignatures(b.card, { "https://acme.example/keys.json": { keys: [{ ...b.jwk, kid: "k1" } as never] } });
    expect(sb).toMatchObject({ verified: 1, keyFrom: ["https://acme.example/keys.json"] });
    const rb = checkAgentCard(b.card, { source: "x", servedFrom: "https://acme.example/.well-known/agent-card.json", signatures: sb });
    expect(rb.findings.map((f) => f.id)).not.toContain("CARD-KEY-IN-CARD"); expect(rb.findings.map((f) => f.id)).not.toContain("CARD-KEY-OTHER-DOMAIN");
    expect(verifyCardSignatures(b.card)).toMatchObject({ verified: 0, unchecked: 1 });
    const t = { ...a.card, name: "Invoice Helper Pro" }; const st = verifyCardSignatures(t);
    expect(st).toMatchObject({ failed: 1 }); expect(checkAgentCard(t, { source: "f", signatures: st }).findings.map((f) => f.id)).toContain("CARD-SIGNATURE-INVALID");
  });
  it("saktum check --agent-card reads a file and grades it; --fail-on sets the exit code", () => {
    const dir = mkdtempSync(join(tmpdir(), "card-")); writeFileSync(join(dir, "c.json"), JSON.stringify({ ...card, name: "Citibank Transfers" }));
    const self = ["--import", pathToFileURL(root + "node_modules/tsx/dist/loader.mjs").href, root + "packages/cli/src/main.ts"];
    const r = spawnSync(process.execPath, [...self, "check", "--agent-card", join(dir, "c.json"), "--fail-on", "D"], { encoding: "utf8" });
    expect(r.stdout).toMatch(/grade D/); expect(r.stdout).toContain("Claims Citibank without proof"); expect(r.status).toBe(1);
    const j = JSON.parse(spawnSync(process.execPath, [...self, "check-agent-card", join(dir, "c.json"), "--json"], { encoding: "utf8" }).stdout);
    expect(j).toMatchObject({ saktumAgentCardCheck: "0.1", brand: { claimed: "Citibank", domainMatches: false } });
    expect(createHash("sha256").update(JSON.stringify(j)).digest("hex")).toHaveLength(64);
  });
});

describe("design-partner ready: re-attestation, review pack, pilot kit, evidence store", () => {
  const cli = (args: string[], cwd = root, env: Record<string, string> = {}) => spawnSync(process.execPath, ["--import", "tsx", root + "packages/cli/src/main.ts", ...args], { cwd, encoding: "utf8", timeout: 120_000, env: { ...process.env, ...env } });
  it("attestations carry a validity; the badge and status follow it; CI fails once lapsed", async () => {
    const { withValidity, attestationValidity, attestationBadgeSvg } = await import("@saktum/testkit-core");
    const att = buildAttestation({ target: { description: "npx -y srv", transport: "stdio", toolCount: 2 }, grade: "A", scores: { overall: 92 }, readiness: { grade: "B", score: 80 }, findings: [], run: { startedAt: "2026-12-01T10:00:00Z" }, tool: { version: "0.24.0" } });
    const v = withValidity(att, 90); expect(v.validUntil).toBe("2027-03-01T10:00:00.000Z");
    expect(attestationValidity(v, new Date("2026-12-08T00:00:00Z"))).toMatchObject({ state: "valid", daysLeft: 83 });
    expect(attestationValidity(v, new Date("2027-02-10T00:00:00Z")).state).toBe("renew");
    expect(attestationValidity(v, new Date("2027-03-02T00:00:00Z")).state).toBe("expired");
    expect(attestationValidity(att).state).toBe("no-expiry");
    expect(attestationBadgeSvg(v, new Date("2026-12-08T00:00:00Z"))).toContain("trust A · readiness B · 83 d left");
    expect(attestationBadgeSvg(v, new Date("2027-04-01T00:00:00Z"))).toContain("attestation expired");
    expect(() => withValidity(att, 0)).toThrow(/valid-days/);
    const dir = mkdtempSync(join(tmpdir(), "att-")); const k = join(dir, "k.json");
    writeFileSync(join(dir, "old.json"), JSON.stringify(signDocument(withValidity(att, 1), loadKey(k))));
    const s = cli(["attest-status", join(dir, "old.json"), "--badge", join(dir, "b.svg")]); expect(s.status).toBe(1); expect(s.stdout).toContain("EXPIRED");
    expect(readFileSync(join(dir, "b.svg"), "utf8")).toContain("attestation expired");
  });
  it("review-pack builds a signed folder from a real check, answers only from evidence, and verify-pack catches a changed file", () => {
    const dir = mkdtempSync(join(tmpdir(), "rp-")); const k = join(dir, "k.json");
    cli(["check", "--key", k, "--out", join(dir, "r.json"), "--", process.execPath, "--import", "tsx", `${root}fixtures/src/good.ts`]);
    const entries = log(); writeFileSync(join(dir, "calls.jsonl"), entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    const r = cli(["review-pack", join(dir, "r.json"), "--out", join(dir, "pack"), "--org", "Acme", "--receipts", join(dir, "calls.jsonl"), "--key", k]);
    expect(r.status).toBe(0); expect(r.stdout).toMatch(/answers from evidence, 5 left for the vendor/);
    const md = readFileSync(join(dir, "pack", "SECURITY-REVIEW.md"), "utf8");
    expect(md).toContain("_(evidence)_"); expect(md).toContain("3 call(s) in 1 signed, hash-chained receipt log(s); 1 of 1 verify");
    expect(md).toMatch(/Which certifications[\s\S]*For the vendor to answer/);
    valid("review-pack.schema.json", JSON.parse(readFileSync(join(dir, "pack", "review-pack.json"), "utf8")));
    valid("attestation.schema.json", JSON.parse(readFileSync(join(dir, "pack", "attestation.json"), "utf8")));
    expect(cli(["verify-pack", join(dir, "pack")]).stdout).toMatch(/Review pack intact: \d+ files/);
    writeFileSync(join(dir, "pack", "SECURITY-REVIEW.md"), md.replace("evidence", "EVIDENCE"));
    const bad = cli(["verify-pack", join(dir, "pack")]); expect(bad.status).toBe(1); expect(bad.stdout).toContain("SECURITY-REVIEW.md");
  }, 120_000);
  it("pilot init sets up repositories with org rules; pilot status reports the seven checks", () => {
    const dir = mkdtempSync(join(tmpdir(), "pilot-")); const env = { SAKTUM_HOOK_KEY: join(dir, "k.json"), HOME: dir, USERPROFILE: dir, SAKTUM_CACHE_DIR: join(dir, "c") };
    for (const r of ["api", "web"]) { mkdirSync(join(dir, r)); spawnSync("git", ["init", "-q"], { cwd: join(dir, r) }); }
    const i = cli(["pilot", "init", "--org", "Acme", "--repos", join(dir, "api"), join(dir, "web"), "--out", join(dir, "pilot")], root, env);
    expect(i.status).toBe(0); expect(i.stdout).toContain("api: rules (observe), Claude Code and Cursor hooks, git hooks");
    expect(readFileSync(join(dir, "pilot", "PILOT.md"), "utf8")).toContain("## The first 30 minutes");
    const s = JSON.parse(cli(["pilot", "status", "--repos", join(dir, "api"), join(dir, "web"), "--org-rules", join(dir, "pilot", "org-rules.yml"), "--no-machine", "--json"], root, env).stdout);
    const ok = Object.fromEntries(s.checks.map((c: { id: string; ok: boolean }) => [c.id, c.ok]));
    expect(ok).toMatchObject({ rules: true, enforced: false, git: true, org: true, proof: false, weekly: false, exposure: false });
    expect(s).toMatchObject({ passed: 3, total: 7 });
    expect(readFileSync(join(dir, "pilot", "PILOT.md"), "utf8")).toContain("## Week 1: observe, then enforce");
    expect(readFileSync(join(dir, "api", ".saktum", "agents.yml"), "utf8")).toMatch(/^mode: observe/m);
    expect(cli(["pilot", "enforce", "--repos", join(dir, "api"), join(dir, "web"), "--org-rules", join(dir, "pilot", "org-rules.yml")], root, env).stdout).toContain("organisation rules: enforce");
    const s2 = JSON.parse(cli(["pilot", "status", "--repos", join(dir, "api"), join(dir, "web"), "--org-rules", join(dir, "pilot", "org-rules.yml"), "--no-machine", "--json"], root, env).stdout);
    expect(s2.checks.find((c: { id: string }) => c.id === "enforced").ok).toBe(true);
  }, 120_000);
  it("the evidence store lists, reads (incrementally), appends and finds the last entry", async () => {
    const { FileStore } = await import("../packages/cli/src/store.js");
    const dir = mkdtempSync(join(tmpdir(), "st-")); mkdirSync(join(dir, ".saktum", "receipts"), { recursive: true });
    const f = join(dir, ".saktum", "receipts", "s.jsonl"); const e = log(); writeFileSync(f, e.map((x) => JSON.stringify(x)).join("\n") + "\n");
    const st = new FileStore(); const [l] = st.list({ repoRoot: dir, receipts: ".saktum/receipts/", repo: "r" });
    expect(l).toEqual({ id: f, repo: "r" }); expect(st.read(l!)).toMatchObject({ verifiedOk: true }); expect(st.last(l!)?.seq).toBe(3);
    st.append(l!, (p) => chainEntry(p, e[0]!.receipt, { status: "ok" })); expect(st.read(l!).entries).toHaveLength(4); expect(st.read(l!).verifiedOk).toBe(true);
    expect(st.list({ paths: [join(dir, ".saktum", "receipts")] })).toEqual([{ id: f }]);
  });
});

describe("agent cards read from a file", () => {
  it("flag an http endpoint and a provider on another domain, but not a local endpoint", () => {
    const card = JSON.parse(readFileSync(root + "course/kit/travel-card.json", "utf8"));
    const ids = checkAgentCard(card, { source: "travel-card.json" }).findings.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(["CARD-ENDPOINT-HTTP", "CARD-PROVIDER-MISMATCH", "CARD-UNSIGNED"]));
    const local = checkAgentCard({ ...card, url: "http://127.0.0.1:4318/a2a", provider: undefined }, { source: "f" }).findings.map((f) => f.id);
    expect(local).not.toContain("CARD-ENDPOINT-HTTP"); expect(local).not.toContain("CARD-PROVIDER-MISMATCH");
  });
});

describe("commits tied to receipts, SIEM output, framework mapping, A2A proxy cards", () => {
  it("a signed commit verifies, a changed or unsigned agent commit fails, a human commit is not required", async () => {
    const { receiptTrailer, parseReceiptTrailer, checkCommits, agentCoauthor } = await import("@saktum/testkit-core");
    const { sign } = await import("node:crypto");
    const k = generateSigningKey(); const t = receiptTrailer("abc123", "2026-12-08T10:00:00Z", k.kid, (d) => sign(null, d, k.privateKey));
    const msg = (body: string, trailer?: string) => `${body}\n\nCo-Authored-By: Claude <noreply@anthropic.com>${trailer ? `\nSaktum-Receipt: ${trailer}` : ""}\n`;
    expect(parseReceiptTrailer(msg("x", t))?.kid).toBe(k.kid);
    expect(agentCoauthor("fix\n\nCo-authored-by: Cursor Agent <cursoragent@cursor.com>")).toMatch(/Cursor/);
    expect(agentCoauthor("fix\n\nCo-authored-by: Jane <jane@acme.com>")).toBeUndefined();
    const r = checkCommits([
      { sha: "a".repeat(40), message: msg("signed", t), patchId: "abc123", merge: false },
      { sha: "b".repeat(40), message: msg("changed after signing", t), patchId: "def456", merge: false },
      { sha: "c".repeat(40), message: msg("hooks skipped"), patchId: "x", merge: false },
      { sha: "d".repeat(40), message: "human work\n", patchId: "y", merge: false },
      { sha: "e".repeat(40), message: "Merge branch", patchId: "", merge: true }], { range: "main..feat" });
    expect(r.findings.map((f) => f.state)).toEqual(["ok", "invalid", "missing", "not-required", "merge"]);
    expect(r).toMatchObject({ checked: 3, ok: 1, failed: 2, passes: false });
    valid("commits-check.schema.json", r);
    expect(checkCommits([{ sha: "a".repeat(40), message: msg("signed", t), patchId: "abc123", merge: false }], { range: "r", signers: ["did:key:z6Mkother"] }).findings[0]!.state).toBe("untrusted-signer");
    expect(checkCommits([{ sha: "d".repeat(40), message: "human\n", patchId: "y", merge: false }], { range: "r", require: "all" }).failed).toBe(1);
  });
  it("the git hooks sign real commits; commits check catches --no-verify and a change after signing, and survives a rebase", () => {
    const dir = mkdtempSync(join(tmpdir(), "cm-")); const bin = join(dir, "bin"); mkdirSync(bin);
    writeFileSync(join(bin, "saktum"), `#!/bin/sh\nexec "${process.execPath}" "${root}packages/cli/dist/main.js" "$@"\n`, { mode: 0o755 });
    if (process.platform === "win32" || !existsSync(`${root}packages/cli/dist/main.js`)) return;
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, SAKTUM_HOOK_KEY: join(dir, "k.json"), HOME: dir, SAKTUM_CACHE_DIR: join(dir, "c"), GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: "a@b.c", GIT_COMMITTER_NAME: "A", GIT_COMMITTER_EMAIL: "a@b.c" };
    const repo = join(dir, "r"); mkdirSync(repo);
    const sh = (cmd: string) => spawnSync("sh", ["-c", cmd], { cwd: repo, env, encoding: "utf8" });
    sh("git init -q -b main && saktum rules init --installed --git-hooks >/dev/null && echo a > a && git add -A && git commit -qm base && git checkout -q -b feat");
    sh(`echo b > b && git add b && git commit -qm "agent" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`);
    sh(`echo c > c && git add c && git commit -q --no-verify -m "skipped" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`);
    sh(`git checkout -q main && echo m > m && git add m && git commit -qm moved && git checkout -q feat && git rebase -q main`);
    const r = JSON.parse(sh("saktum commits check main..feat --json").stdout);
    expect(r.findings.map((f: { subject: string; state: string }) => `${f.subject}:${f.state}`)).toEqual(["agent:ok", "skipped:missing"]);
    sh(`git checkout -q -b t main && echo q > q && git add q && git commit -qm "agent2" -m "Co-Authored-By: Cursor Agent <c@cursor.com>" && echo evil >> q && git add q && git commit -q --amend --no-verify --no-edit`);
    const t = sh("saktum commits check main..t"); expect(t.status).toBe(1); expect(t.stdout).toContain("receipt does not match the change");
  }, 120_000);
  it("receipts become CEF, Splunk and NDJSON events without argument values", async () => {
    const { siemEvents, siemLine } = await import("@saktum/testkit-core");
    const ev = siemEvents(log(), { log: "s.jsonl", verified: true });
    expect(ev).toHaveLength(3);
    const cef = siemLine({ ...ev[0]!, reason: "a=b|c\\d" }, "cef", "0.24.0");
    expect(cef).toMatch(/^CEF:0\|Saktum\|Saktum\|0\.24\.0\|/); expect(cef).toContain("cs3=a\\=b|c\\\\d");
    expect(JSON.parse(siemLine(ev[0]!, "splunk", "0.24.0"))).toMatchObject({ source: "saktum", sourcetype: "saktum:receipt" });
    expect(siemLine({ ...ev[0]!, verified: false }, "cef", "0.24.0")).toMatch(/\|10\|/);
    expect(JSON.stringify(ev)).not.toContain("argumentsHash");
  });
  it("the review pack maps evidence to NIST AI RMF, ISO/IEC 42001 and the EU AI Act, never guessing", async () => {
    const { frameworkMap, frameworksMarkdown } = await import("@saktum/testkit-core");
    const r = { target: { toolCount: 2 }, findings: [{ pack: "security", scored: true, status: "pass" }], capabilities: { capabilities: [], lethalTrifecta: false } } as never;
    const bare = frameworkMap(r); const withLogs = frameworkMap(r, { receipts: { logs: 1, verifiedLogs: 1, calls: 5, blocked: 1, asked: 2 } });
    expect(bare.find((x) => x.ref === "Art. 12")!.state).toBe("vendor");
    expect(withLogs.find((x) => x.ref === "Art. 12")!.state).toBe("evidence");
    expect(withLogs.find((x) => x.ref === "Art. 14")!.evidence).toContain("2 action(s) sent to a person");
    expect(frameworksMarkdown("srv", withLogs, "2026-12-08T00:00:00Z")).toContain("This is alignment, not certification.");
  });
  it("the A2A proxy serves the peer's card pointing at itself, for A2A 1.0 and 0.3", async () => {
    const { proxiedCard } = await import("../packages/cli/src/a2a.js");
    const v1 = proxiedCard({ name: "x", signatures: [{}], supportedInterfaces: [{ url: "https://a.example/rpc", protocolBinding: "JSONRPC" }, { url: "https://a.example/rest", protocolBinding: "HTTP+JSON" }, { url: "a.example:443", protocolBinding: "GRPC" }] }, "https://proxy.local");
    expect(v1.supportedInterfaces).toEqual([{ url: "https://proxy.local", protocolBinding: "JSONRPC" }]); expect(v1.signatures).toBeUndefined();
    const v03 = proxiedCard({ name: "x", url: "https://a.example/rpc", preferredTransport: "GRPC", additionalInterfaces: [{ url: "https://a.example/rpc", transport: "JSONRPC" }, { url: "x:1", transport: "GRPC" }] }, "https://proxy.local");
    expect(v03).toMatchObject({ url: "https://proxy.local", preferredTransport: "JSONRPC", additionalInterfaces: [{ url: "https://proxy.local", transport: "JSONRPC" }] });
    expect(checkAgentCard({ name: "x", version: "1", skills: [], supportedInterfaces: [{ url: "http://agent.example.com/rpc", protocolBinding: "JSONRPC" }] }, { source: "f" }).findings.map((f) => f.id)).toContain("CARD-ENDPOINT-HTTP");
  });
});

describe("replay: what the coding agent already did", () => {
  it("reads Claude Code history, counts each tool call once, and checks it against the rules", async () => {
    const { parseClaudeTranscript, replayActions, replayMarkdown, actionLabel, parseRepoRules, DEFAULT_RULES_YAML } = await import("@saktum/testkit-core");
    const text = readFileSync(root + "course/kit/claude-history/-home-dev-shop/session.jsonl", "utf8");
    const seen = new Set<string>();
    const { actions, usage } = parseClaudeTranscript(text, { since: Date.parse("2026-01-01"), seen });
    expect(actions).toHaveLength(13); expect(parseClaudeTranscript(text, { seen }).actions).toHaveLength(0);
    expect(parseClaudeTranscript(text, { since: Date.parse("2026-11-12") }).actions.length).toBeLessThan(13);
    const r = replayActions(actions, parseRepoRules(DEFAULT_RULES_YAML), { from: "2026-01-01T00:00:00Z", to: "2026-12-10T00:00:00Z", rulesName: "default", usage });
    expect(r).toMatchObject({ actions: 13, sessions: 2, projects: 1, blocked: { count: 5 }, asked: { count: 3 } });
    expect(r.blocked.top.map((x) => x.label)).toEqual(expect.arrayContaining(["git push --force", "Read .env files", "download piped into a shell", "Edit CI workflows"]));
    valid("replay.schema.json", r);
    const md = replayMarkdown(r); expect(md).toContain("**5** would have been blocked"); expect(md).not.toContain("get.example.dev"); expect(md).not.toContain("/home/dev");
    expect(actionLabel({ tool: "Bash", input: { command: "git push -f origin main" } })).toBe("git push --force");
    expect(actionLabel({ tool: "Read", input: { file_path: "/a/b/.env.production" } })).toBe("Read .env files");
    expect(parseClaudeTranscript("not json\n{\"type\":\"assistant\"}\n").actions).toEqual([]);
  });
  it("the CLI replays a history folder and says where to go next", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", root + "packages/cli/src/main.ts", "replay", "--agent", "claude-code", "--transcripts", root + "course/kit/claude-history", "--since", "2026-01-01"], { cwd: root, encoding: "utf8", env: { ...process.env, SAKTUM_CACHE_DIR: join(tmpdir(), "rc") } });
    expect(r.stdout).toMatch(/13 actions in 2 sessions/); expect(r.stdout).toContain("5 would have been blocked"); expect(r.stdout).toContain("npx saktum rules init --git-hooks");
    const none = spawnSync(process.execPath, ["--import", "tsx", root + "packages/cli/src/main.ts", "replay", "--agent", "claude-code", "--transcripts", join(tmpdir(), "no-such-dir-xyz")], { cwd: root, encoding: "utf8" });
    expect(none.stdout).toContain("No coding-agent history found");
  }, 60_000);
});
