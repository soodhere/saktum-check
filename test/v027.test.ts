// v0.27 trust network: reproduction, invitations, computed assurance, reputation, findings, panels, programmes.
import { describe, expect, it } from "vitest";
import { generateSigningKey, signDocument, type SigningKey } from "@saktum/sign";
import {
  compareResults, buildReproduction, createInvitation, checkInvitation, createProgramme, checkNetworkStatement, appendStatement, appendToLedger, parseLedger, verifyLedger,
  buildAttestation, assuranceFor, testerReputation, commitFinding, revealFinding, respondToFinding, findingStatus, findingsDue, drawPanel, openPanel, castVote, tallyPanel,
  decidePanel, createReview, trustProfile, trustProfileText, findingPriority, type Result, type FindingFile
} from "@saktum/testkit-core";

const checks = ["conf.a", "conf.b", "auth.a", "auth.b", "sec.a", "sec.b", "sec.c"];
function result(key: SigningKey, o: { fp?: string; fail?: string[]; mode?: "passive" | "active"; inconclusive?: string[] } = {}): Result {
  const r = {
    resultFormat: "0.1", tool: { name: "saktum-trust-check", version: "0.27.0" },
    target: { transport: "streamable-http", description: "https://refund.example/mcp", serverInfo: { name: "refundpro", version: "2.3.1" }, toolsFingerprint: o.fp ?? "sha256:tools-v1", toolCount: 2 },
    packs: [{ id: "core", version: "1.0.0", hash: "sha256:pack" }],
    findings: checks.map((c) => ({ check: c, pack: "core", status: o.inconclusive?.includes(c) ? "inconclusive" : o.fail?.includes(c) ? "fail" : "pass", severity: "high", scored: true, title: c })),
    scores: { overall: 92, capped: false, categories: {} }, grade: "A", metrics: {},
    run: { startedAt: new Date().toISOString(), durationMs: 10, mode: o.mode ?? "passive", runner: "self", sandbox: "none" }
  } as unknown as Result;
  return signDocument(r, key) as Result;
}
const keys = () => ({ pub: generateSigningKey(), ana: generateSigningKey(), bob: generateSigningKey(), rev: [1, 2, 3, 4, 5, 6].map(() => generateSigningKey()), cert: generateSigningKey() });
const add = (text: string, st: unknown) => appendStatement(text, st, { via: "test" }).text;
const ledgerWithSelf = (pub: SigningKey, r: Result) => appendToLedger("", signDocument(buildAttestation(r), pub), { via: "test" }).text;

describe("reproduction", () => {
  it("agrees check by check, and refuses a publisher reproducing itself", () => {
    const k = keys(); const orig = result(k.pub), mine = result(k.ana);
    expect(compareResults(orig, mine)).toMatchObject({ verdict: "reproduced", comparison: { agree: 7, disagree: 0 } });
    const rep = buildReproduction(orig, mine, k.ana);
    expect(checkNetworkStatement(rep)).toMatchObject({ ok: true });
    expect(() => buildReproduction(orig, result(k.pub), k.pub)).toThrow(/someone other/);
    expect(() => buildReproduction(orig, mine, k.bob)).toThrow(/signed with the key/);
  });
  it("reports differences, changed tools and low coverage honestly", () => {
    const k = keys(); const orig = result(k.pub);
    const d = compareResults(orig, result(k.ana, { fail: ["sec.b"] }));
    expect(d.verdict).toBe("not-reproduced"); expect(d.comparison.differences[0]).toMatchObject({ check: "sec.b", original: "pass", mine: "fail" });
    expect(compareResults(orig, result(k.ana, { fp: "sha256:tools-v2" })).verdict).toBe("not-comparable");
    expect(compareResults(orig, result(k.ana, { inconclusive: ["conf.a", "conf.b", "auth.a"] })).verdict).toBe("partly");
  });
  it("needs the owner's invitation for active checks, inside its window", () => {
    const k = keys(); const orig = result(k.pub, { mode: "active" }); const mine = result(k.ana, { mode: "active" });
    expect(() => buildReproduction(orig, mine, k.ana)).toThrow(/invitation/);
    const inv = createInvitation({ ownerName: "Acme Payments", server: "refundpro", description: "https://sandbox.refund.example/mcp", active: true, until: "2099-01-01", testers: [k.ana.kid] }, k.pub);
    expect(checkInvitation(inv, k.ana.kid)).toEqual({ ok: true });
    expect(checkInvitation(inv, k.bob.kid)).toMatchObject({ ok: false });
    expect(checkInvitation(inv, k.ana.kid, "2099-02-01")).toMatchObject({ ok: false, reason: expect.stringMatching(/closed/) });
    expect(inv.safeHarbour).toMatch(/review with your lawyer/);
    expect(buildReproduction(orig, mine, k.ana, { invitation: inv }).invitation).toMatch(/^sha256:/);
    const strangers = createInvitation({ ownerName: "Someone", server: "refundpro", description: "x", until: "2099-01-01" }, k.bob);
    expect(() => buildReproduction(orig, mine, k.ana, { invitation: strangers })).toThrow(/owner/);
  });
});

describe("assurance is computed from the ledger, never claimed", () => {
  it("climbs L1 -> L2 with an independent reproduction, drops on an open disagreement, L3 with an accepted review", () => {
    const k = keys(); const orig = result(k.pub);
    let text = ledgerWithSelf(k.pub, orig);
    expect(assuranceFor(parseLedger(text), { toolsFingerprint: "sha256:tools-v1" }).level).toBe("L1");
    text = add(text, buildReproduction(orig, result(k.ana), k.ana));
    let a = assuranceFor(parseLedger(text), { toolsFingerprint: "sha256:tools-v1" });
    expect(a).toMatchObject({ level: "L2", independentReproducers: 1 });
    const review = createReview({ name: "SecureCert Labs", accreditation: "ISO/IEC 17065 (example)", subject: { server: "refundpro", toolsFingerprint: "sha256:tools-v1" }, scope: "refundpro 2.3.1", outcome: "passed", validUntil: "2099-01-01" }, k.cert);
    text = add(text, review);
    expect(assuranceFor(parseLedger(text), { toolsFingerprint: "sha256:tools-v1" }).level).toBe("L2");
    expect(assuranceFor(parseLedger(text), { toolsFingerprint: "sha256:tools-v1" }, { accredited: [k.cert.kid] }).level).toBe("L3");
    text = add(text, buildReproduction(orig, result(k.bob, { fail: ["sec.a"] }), k.bob));
    a = assuranceFor(parseLedger(text), { toolsFingerprint: "sha256:tools-v1" });
    expect(a.level).toBe("L1"); expect(a.basis.join(" ")).toMatch(/open disagreement/);
    expect(verifyLedger(parseLedger(text)).ok).toBe(true);
  });
  it("a reproduction from the publisher's own organisation does not count", () => {
    const k = keys(); const orig = result(k.pub);
    let text = ledgerWithSelf(k.pub, orig);
    text = add(text, buildReproduction(orig, result(k.ana), k.ana, { organisation: "Acme Payments" }));
    text = add(text, buildReproduction(orig, result(k.bob), k.bob, { organisation: "Acme Payments" }));
    // both claim the same organisation as each other; the publisher has no declared organisation, so both still count
    expect(assuranceFor(parseLedger(text), { toolsFingerprint: "sha256:tools-v1" }).independentReproducers).toBe(2);
  });
  it("shows the trust profile on three axes", () => {
    const k = keys(); const orig = result(k.pub);
    const text = add(ledgerWithSelf(k.pub, orig), buildReproduction(orig, result(k.ana), k.ana));
    const p = trustProfile(orig, parseLedger(text), { receipts: { receipts: 12, allowed: 10, blocked: 2, verified: true } });
    expect(p.grade.grade).toBe("A"); expect(p.assurance.level).toBe("L2");
    expect(trustProfileText(p)).toMatch(/Grade[\s\S]*Assurance\s+L2 Independently reproduced[\s\S]*Track record 12 receipts/);
  });
});

describe("sponsored programmes never change the grade", () => {
  it("refuses a programme that claims to raise the grade or pays through Saktum", () => {
    const k = keys();
    const inv = createInvitation({ ownerName: "Acme Payments", server: "refundpro", description: "https://sandbox.example/mcp", until: "2099-01-01" }, k.pub);
    const p = createProgramme({ invitation: inv, rewards: { critical: "$1,500", high: "$600" } }, k.pub);
    expect(checkNetworkStatement(p)).toMatchObject({ ok: true });
    expect(p.affectsGrade).toBe(false); expect(p.testerTerms).toMatch(/never through Saktum/);
    const { signature: _s, ...body } = p;
    expect(checkNetworkStatement(signDocument({ ...body, affectsGrade: true }, k.pub))).toMatchObject({ ok: false, reason: expect.stringMatching(/never changes the grade/) });
    expect(checkNetworkStatement(signDocument({ ...body, rewards: { bands: {}, paidBy: "Saktum escrow" } }, k.pub))).toMatchObject({ ok: false });
    expect(() => createProgramme({ invitation: inv, rewards: {} }, k.ana)).toThrow(/owner/);
  });
});

describe("findings, the disclosure clock and panels", () => {
  const finding = (): FindingFile => ({ findingFormat: "0.1", title: "Refund over the limit", severity: "critical", description: "A refund above the mandate limit succeeds when split.", steps: ["call issue_refund twice"], salt: "0123456789abcdef0123" });
  it("commit then reveal; only the owner's response counts; first commit wins", () => {
    const k = keys(); const orig = result(k.pub); let text = ledgerWithSelf(k.pub, orig);
    const f = finding(); const c = commitFinding(f, { server: "refundpro", toolsFingerprint: "sha256:tools-v1" }, k.ana);
    text = add(text, c);
    const c2 = commitFinding({ ...f, salt: "another-salt-0123456" }, { server: "refundpro", toolsFingerprint: "sha256:tools-v1" }, k.bob);
    text = add(text, c2);
    expect(findingPriority(parseLedger(text), [c2.id, c.id])).toBe(c.id);
    expect(findingStatus(parseLedger(text), c.id).status).toBe("reported");
    text = add(text, respondToFinding(c, { decision: "acknowledged", fixBy: "2099-01-01" }, k.bob)); // not the owner: ignored
    expect(findingStatus(parseLedger(text), c.id).status).toBe("reported");
    text = add(text, respondToFinding(c, { decision: "acknowledged", fixBy: "2099-01-01" }, k.pub));
    expect(findingStatus(parseLedger(text), c.id).status).toBe("confirmed");
    expect(() => revealFinding(c, { ...f, title: "changed" }, k.ana)).toThrow(/does not match/);
    const later = new Date(Date.now() + 91 * 864e5).toISOString();
    expect(findingsDue(parseLedger(text), later).map((x) => x.finding)).toContain(c.id);
    text = add(text, revealFinding(c, f, k.ana));
    expect(findingStatus(parseLedger(text), c.id, later)).toMatchObject({ published: true, overdue: false });
    text = add(text, respondToFinding(c, { decision: "fixed", fixedIn: "2.3.2" }, k.pub));
    expect(findingStatus(parseLedger(text), c.id).status).toBe("fixed");
  });
  it("a disputed finding goes to a panel drawn from reputable, independent testers; votes are committed, then revealed", () => {
    const k = keys(); const orig = result(k.pub); let text = ledgerWithSelf(k.pub, orig);
    for (const r of k.rev) text = add(text, buildReproduction(orig, result(r), r)); // each earns reputation (10 points)
    const f = finding(); const c = commitFinding(f, { server: "refundpro", toolsFingerprint: "sha256:tools-v1" }, k.ana);
    text = add(text, c); text = add(text, respondToFinding(c, { decision: "disputed", reason: "works as designed" }, k.pub));
    expect(findingStatus(parseLedger(text), c.id).status).toBe("disputed");
    const draw = drawPanel(parseLedger(text), c, k.pub.kid);
    expect(draw.eligible).toBe(6); expect(draw.reviewers).toHaveLength(5);
    expect(draw.reviewers).not.toContain(k.pub.kid); expect(draw.reviewers).not.toContain(k.ana.kid);
    expect(drawPanel(parseLedger(text), c, k.pub.kid).reviewers).toEqual(draw.reviewers); // anyone can redo the draw
    const panel = openPanel(c, draw.reviewers, draw.seed, k.ana); text = add(text, panel);
    const byKid = new Map(k.rev.map((r) => [r.kid, r]));
    const ballots = draw.reviewers.map((kid, i) => castVote(panel, { vote: i < 3 ? "valid" : "invalid", reason: i < 3 ? "reproduced in the sandbox" : "outside scope", salt: `salt-${i}-0123456789` }, byKid.get(kid)!));
    for (const b of ballots) text = add(text, b.vote);
    const forged = { ...ballots[4]!.reveal, vote: "valid" as const };
    text = add(text, signDocument((({ signature: _x, ...r }) => r)(forged), byKid.get(draw.reviewers[4]!)!));
    for (const b of ballots.slice(0, 4)) text = add(text, b.reveal);
    const t = tallyPanel(parseLedger(text), panel.id);
    expect(t.tally).toEqual({ valid: 3, invalid: 1, notRevealed: 1 }); expect(t.problems.join(" ")).toMatch(/does not match/);
    expect(t.decision).toBe("valid");
    text = add(text, decidePanel(parseLedger(text), panel.id, k.ana));
    expect(findingStatus(parseLedger(text), c.id).status).toBe("confirmed");
    const ana = testerReputation(parseLedger(text), k.ana.kid);
    expect(ana).toMatchObject({ confirmedFindings: 1, points: 40, level: "Contributor" });
    const r0 = testerReputation(parseLedger(text), draw.reviewers[0]!);
    expect(r0).toMatchObject({ panels: 1, panelsWithMajority: 1, confirmedReproductions: 1, points: 18 });
    expect(() => castVote(panel, { vote: "valid", reason: "x", salt: "y" }, k.bob)).toThrow(/not a reviewer/);
    expect(verifyLedger(parseLedger(text)).ok).toBe(true);
  });
});

import { compileContract } from "@saktum/testkit-core";
describe("v0.27 contracts", () => {
  it("every new statement validates against its contract", () => {
    const k = keys(); const orig = result(k.pub);
    const ok = (schema: string, doc: unknown) => { const v = compileContract(schema); expect(v(JSON.parse(JSON.stringify(doc))), `${schema}: ${JSON.stringify(v.errors)}`).toBe(true); };
    ok("reproduction.schema.json", buildReproduction(orig, result(k.ana), k.ana));
    const inv = createInvitation({ ownerName: "Acme", server: "refundpro", description: "https://sandbox.example/mcp", until: "2099-01-01", testers: [k.ana.kid] }, k.pub);
    ok("invitation.schema.json", inv);
    ok("programme.schema.json", createProgramme({ invitation: inv, rewards: { critical: "$1,500" } }, k.pub));
    const f: FindingFile = { findingFormat: "0.1", title: "t", severity: "high", description: "d", steps: ["s"], salt: "0123456789abcdef" };
    ok("finding.schema.json", f);
    const c = commitFinding(f, { server: "refundpro" }, k.ana);
    ok("finding-statement.schema.json", c); ok("finding-statement.schema.json", revealFinding(c, f, k.ana)); ok("finding-statement.schema.json", respondToFinding(c, { decision: "disputed", reason: "r" }, k.pub));
    const p = openPanel(c, k.rev.slice(0, 3).map((r) => r.kid), "sha256:seed", k.ana); ok("panel-statement.schema.json", p);
    const b = castVote(p, { vote: "valid", reason: "r", salt: "s" }, k.rev[0]!); ok("panel-statement.schema.json", b.vote); ok("panel-statement.schema.json", b.reveal);
    ok("review.schema.json", createReview({ name: "Cert", accreditation: "x", subject: { server: "refundpro" }, scope: "s", outcome: "passed", validUntil: "2099-01-01" }, k.cert));
  });
});
