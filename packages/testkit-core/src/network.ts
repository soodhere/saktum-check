// The trust network (v0.27, Rebaseline 23.0): trust that rises as others verify it, without money.
// Three axes: Grade (deterministic checks, never bought), Assurance (who checked it besides the publisher: L1 self-tested,
// L2 independently reproduced, L3 accredited review, L4 continuously verified; computed from the public record, never
// claimed) and Track record (receipts). Everything here is a signed statement that can go into the public ledger:
// reproductions, testing invitations, sponsored programmes, findings (commit, then reveal), owner responses, panels
// (votes committed, then revealed) and accredited reviews. Saktum never holds, moves or pays out money: rewards are
// paid by sponsors outside Saktum, and sponsored testing never changes a grade.
import { canonicalize, sha256Tag, signDocument, verifyDocument, type Signature, type SigningKey } from "@saktum/sign";
import type { Result, Finding } from "./types.js";
import type { LedgerEntry } from "./ledger.js";

const nowIso = () => new Date().toISOString();
const DAY = 864e5;
const digest = (x: unknown) => sha256Tag(canonicalize(x));
const idOf = (prefix: string, x: unknown) => prefix + digest(x).slice(7, 23);
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;

export const NETWORK_TYPES = ["reproduction", "invitation", "programme", "finding-commit", "finding-reveal", "finding-response", "panel-open", "panel-vote", "panel-reveal", "panel-decision", "review"] as const;
export type NetworkType = typeof NETWORK_TYPES[number];
export interface Subject { server: string; toolsFingerprint?: string; version?: string }
interface Base { statementFormat: "0.1"; type: NetworkType; at: string; signature?: Signature; subject?: Subject }
export const DISCLOSURE_DAYS = 90;
export const REPRODUCTION_FRESH_DAYS = 30;
export const SAFE_HARBOUR_TEMPLATE =
  "TEMPLATE, review with your lawyer before use. The owner authorises the named testers to test the listed target, within the scope and window above, " +
  "in the sandbox given. The owner will not pursue legal action for good-faith testing within this scope. Testers must not access other systems, " +
  "real customers' data or production, must stop and report if they reach data outside the scope, and must follow the disclosure terms.";

// ---------------------------------------------------------------- reproduction
export interface Reproduction extends Base {
  type: "reproduction";
  original: { resultDigest: string; signer: string; toolsFingerprint?: string; grade: string | null; packs: { id: string; version: string; hash: string }[]; mode: string; checkedAt: string };
  mine: { resultDigest: string; signer: string; toolsFingerprint?: string; grade: string | null; mode: string; checkedAt: string };
  comparison: { compared: number; agree: number; disagree: number; inconclusive: number; differences: { check: string; subject?: string; original: string; mine: string }[] };
  verdict: "reproduced" | "partly" | "not-reproduced" | "not-comparable";
  reason?: string; invitation?: string; programme?: string; organisation?: string; note: string;
}
const keyOf = (f: { check: string; subject?: string }) => `${f.check}\u0000${f.subject ?? ""}`;
const decisive = (s: string) => s === "pass" || s === "fail";

/** Compare an original signed result with an independent rerun, check by check. Pure: signatures are checked by the caller. */
export function compareResults(original: Result, mine: Result): Pick<Reproduction, "comparison" | "verdict" | "reason"> {
  const empty = { compared: 0, agree: 0, disagree: 0, inconclusive: 0, differences: [] };
  if (original.target.toolsFingerprint && mine.target.toolsFingerprint && original.target.toolsFingerprint !== mine.target.toolsFingerprint)
    return { comparison: empty, verdict: "not-comparable", reason: "the tools changed since the original run (different tools fingerprint): reproduce against the same version" };
  const packKey = (p: { id: string; version: string; hash: string }) => `${p.id}@${p.version}#${p.hash}`;
  const theirs = new Set(original.packs.map(packKey)); const missing = mine.packs.filter((p) => !theirs.has(packKey(p))).map((p) => `${p.id}@${p.version}`);
  if (missing.length) return { comparison: empty, verdict: "not-comparable", reason: `different check packs (${missing.slice(0, 3).join(", ")}): use the same Saktum Check version as the original (${original.tool.version})` };
  const scored = (r: Result) => new Map(r.findings.filter((f: Finding) => f.scored && !f.suppressed).map((f) => [keyOf(f), f]));
  const a = scored(original), b = scored(mine);
  const c = { compared: 0, agree: 0, disagree: 0, inconclusive: 0, differences: [] as Reproduction["comparison"]["differences"] };
  for (const [k, fa] of a) {
    if (!decisive(fa.status)) continue; // the original could not decide it (skipped, not applicable, inconclusive): nothing to reproduce
    const fb = b.get(k); c.compared++;
    if (!fb || !decisive(fb.status)) { c.inconclusive++; continue; }
    if (fa.status === fb.status) c.agree++; else { c.disagree++; c.differences.push({ check: fa.check, ...(fa.subject ? { subject: fa.subject } : {}), original: fa.status, mine: fb.status }); }
  }
  for (const [k, fb] of b) if (!a.has(k) && decisive(fb.status) && fb.status === "fail") { c.compared++; c.disagree++; c.differences.push({ check: fb.check, ...(fb.subject ? { subject: fb.subject } : {}), original: "not run", mine: fb.status }); }
  const decided = c.agree + c.disagree;
  const verdict = c.disagree > 0 ? "not-reproduced" : c.agree >= 5 && decided / Math.max(1, c.compared) >= 0.8 ? "reproduced" : "partly";
  return { comparison: c, verdict, ...(verdict === "partly" ? { reason: `only ${c.agree} of ${c.compared} scored checks could be compared (an active original needs an invitation to rerun its active checks)` } : {}) };
}

/** Build and sign a reproduction. The reproducer must have signed `mine` with the same key, and must not be the original's signer. */
export function buildReproduction(original: Result, mine: Result, key: SigningKey, o: { invitation?: Invitation; programme?: string; organisation?: string } = {}): Reproduction {
  const vo = verifyDocument(original as never), vm = verifyDocument(mine as never);
  if (!vo.valid) throw new Error(`the original result's signature is not valid (${vo.reason})`);
  if (!vm.valid || vm.kid !== key.kid) throw new Error("your rerun must be signed with the key you reproduce with");
  if (vo.kid === key.kid) throw new Error("a reproduction must come from someone other than the original's signer (use your own key)");
  if (mine.run.mode === "active" && !o.invitation) throw new Error("active checks need the owner's signed testing invitation (--invitation)");
  if (o.invitation) { const ci = checkInvitation(o.invitation, key.kid); if (!ci.ok) throw new Error(`invitation: ${ci.reason}`); if (o.invitation.owner.id !== vo.kid) throw new Error("the invitation must be signed by the original result's signer (the owner)"); }
  const cmp = compareResults(original, mine);
  const server = String((original.target.serverInfo as { name?: string } | undefined)?.name ?? original.target.description);
  const doc: Omit<Reproduction, "signature"> = {
    statementFormat: "0.1", type: "reproduction", at: nowIso(),
    subject: { server, ...(original.target.toolsFingerprint ? { toolsFingerprint: original.target.toolsFingerprint } : {}), ...((original.target.serverInfo as { version?: string } | undefined)?.version ? { version: String((original.target.serverInfo as { version?: string }).version) } : {}) },
    original: { resultDigest: digest(original), signer: vo.kid!, ...(original.target.toolsFingerprint ? { toolsFingerprint: original.target.toolsFingerprint } : {}), grade: original.grade ?? null, packs: original.packs, mode: original.run.mode, checkedAt: original.run.startedAt },
    mine: { resultDigest: digest(mine), signer: key.kid, ...(mine.target.toolsFingerprint ? { toolsFingerprint: mine.target.toolsFingerprint } : {}), grade: mine.grade ?? null, mode: mine.run.mode, checkedAt: mine.run.startedAt },
    ...cmp, ...(o.invitation ? { invitation: digest(o.invitation) } : {}), ...(o.programme ? { programme: o.programme } : {}), ...(o.organisation ? { organisation: o.organisation } : {}),
    note: "An independent rerun of the same checks, signed by the reproducer. It proves who reran what and what they saw; it is not a certification."
  };
  return signDocument(doc, key) as Reproduction;
}

// ---------------------------------------------------------------- invitations and programmes
export interface Invitation extends Base {
  type: "invitation"; id: string; owner: { id: string; name: string }; target: { server: string; description: string; toolsFingerprint?: string };
  sandbox?: string; active: boolean; callTools?: string[]; window: { from: string; until: string }; testers: "open" | string[]; safeHarbour: string; terms?: string[];
}
export function createInvitation(o: { ownerName: string; server: string; description: string; toolsFingerprint?: string; sandbox?: string; active?: boolean; callTools?: string[]; from?: string; until: string; testers?: string[]; terms?: string[] }, key: SigningKey): Invitation {
  if (!o.until || Number.isNaN(Date.parse(o.until))) throw new Error("--until must be a date (YYYY-MM-DD)");
  const body = { statementFormat: "0.1" as const, type: "invitation" as const, at: nowIso(), owner: { id: key.kid, name: o.ownerName }, subject: { server: o.server, ...(o.toolsFingerprint ? { toolsFingerprint: o.toolsFingerprint } : {}) },
    target: { server: o.server, description: o.description, ...(o.toolsFingerprint ? { toolsFingerprint: o.toolsFingerprint } : {}) }, ...(o.sandbox ? { sandbox: o.sandbox } : {}),
    active: Boolean(o.active), ...(o.callTools?.length ? { callTools: o.callTools } : {}), window: { from: o.from ?? nowIso().slice(0, 10), until: o.until },
    testers: o.testers?.length ? o.testers : "open" as const, safeHarbour: SAFE_HARBOUR_TEMPLATE, ...(o.terms?.length ? { terms: o.terms } : {}) };
  return signDocument({ ...body, id: idOf("inv_", body) }, key) as Invitation;
}
export function checkInvitation(inv: Invitation, testerKid?: string, today = nowIso().slice(0, 10)): { ok: true } | { ok: false; reason: string } {
  const v = verifyDocument(inv as never);
  if (inv?.type !== "invitation" || !v.valid || v.kid !== inv.owner?.id) return { ok: false, reason: "not a validly signed invitation from its owner" };
  if (today < inv.window.from) return { ok: false, reason: `the window opens on ${inv.window.from}` };
  if (today > inv.window.until) return { ok: false, reason: `the window closed on ${inv.window.until}` };
  if (testerKid && inv.testers !== "open" && !inv.testers.includes(testerKid)) return { ok: false, reason: "you are not one of the invited testers" };
  return { ok: true };
}
/** A sponsored testing programme: the publisher invites testing of its own tool and pays rewards itself, outside Saktum. Never changes the grade. */
export interface Programme extends Base {
  type: "programme"; id: string; sponsor: { id: string; name: string }; invitation: Invitation; rewards: { bands: Record<string, string>; paidBy: "sponsor, outside Saktum" };
  disclosureDays: number; affectsGrade: false; testerTerms: string; status: "open" | "closed";
}
export function createProgramme(o: { invitation: Invitation; rewards: Record<string, string>; status?: "open" | "closed" }, key: SigningKey): Programme {
  if (o.invitation.owner.id !== key.kid) throw new Error("only the invitation's owner can sponsor a programme for it");
  const body = { statementFormat: "0.1" as const, type: "programme" as const, at: nowIso(), subject: o.invitation.subject, sponsor: o.invitation.owner, invitation: o.invitation,
    rewards: { bands: o.rewards, paidBy: "sponsor, outside Saktum" as const }, disclosureDays: DISCLOSURE_DAYS, affectsGrade: false as const,
    testerTerms: "Rewards are set and paid by the sponsor, never through Saktum; testers are paid per valid finding, never for a clean report; every finding is published after the disclosure window, fixed or not. " + SAFE_HARBOUR_TEMPLATE,
    status: o.status ?? "open" as const };
  return signDocument({ ...body, id: idOf("prg_", body) }, key) as Programme;
}

// ---------------------------------------------------------------- findings: commit, reveal, response
export interface FindingFile { findingFormat: "0.1"; title: string; severity: "critical" | "high" | "medium" | "low"; description: string; steps: string[]; check?: string; cvss?: string; evidence?: string[]; regressionTest?: Record<string, unknown>; salt: string }
export interface FindingCommit extends Base { type: "finding-commit"; id: string; tester: string; commitment: string; severity: FindingFile["severity"]; programme?: string; invitation?: string }
export interface FindingReveal extends Base { type: "finding-reveal"; finding: string; content: FindingFile }
export interface FindingResponse extends Base { type: "finding-response"; finding: string; decision: "acknowledged" | "disputed" | "duplicate" | "fixed"; duplicateOf?: string; severity?: FindingFile["severity"]; fixBy?: string; fixedIn?: string; reason?: string }
export const commitmentOf = (f: FindingFile) => digest(f);
export function commitFinding(f: FindingFile, subject: Subject, key: SigningKey, o: { programme?: string; invitation?: string } = {}): FindingCommit {
  if (!f.salt || f.salt.length < 16) throw new Error("the finding needs a random salt of 16+ characters (saktum finding new writes one)");
  const body = { statementFormat: "0.1" as const, type: "finding-commit" as const, at: nowIso(), subject, tester: key.kid, commitment: commitmentOf(f), severity: f.severity, ...(o.programme ? { programme: o.programme } : {}), ...(o.invitation ? { invitation: o.invitation } : {}) };
  return signDocument({ ...body, id: idOf("fnd_", body) }, key) as FindingCommit;
}
export const revealFinding = (commit: FindingCommit, f: FindingFile, key: SigningKey): FindingReveal => {
  if (commitmentOf(f) !== commit.commitment) throw new Error("this finding does not match the commitment (changed since it was committed?)");
  return signDocument({ statementFormat: "0.1", type: "finding-reveal", at: nowIso(), subject: commit.subject, finding: commit.id, content: f }, key) as FindingReveal;
};
export const respondToFinding = (commit: FindingCommit, r: Omit<FindingResponse, "statementFormat" | "type" | "at" | "finding" | "signature" | "subject">, key: SigningKey): FindingResponse =>
  signDocument({ statementFormat: "0.1", type: "finding-response", at: nowIso(), subject: commit.subject, finding: commit.id, ...r }, key) as FindingResponse;

// ---------------------------------------------------------------- panels: commit votes, then reveal
export type Vote = "valid" | "invalid";
export interface PanelOpen extends Base { type: "panel-open"; id: string; finding: string; question: string; reviewers: string[]; seed: string; commitBy: string; revealBy: string }
export interface PanelVote extends Base { type: "panel-vote"; panel: string; reviewer: string; commitment: string }
export interface PanelReveal extends Base { type: "panel-reveal"; panel: string; reviewer: string; vote: Vote; severity?: FindingFile["severity"]; reason: string; salt: string }
export interface PanelDecision extends Base { type: "panel-decision"; panel: string; finding: string; tally: { valid: number; invalid: number; notRevealed: number }; decision: "valid" | "invalid" | "no-decision"; reveals: string[] }
export const voteCommitment = (v: { panel: string; reviewer: string; vote: Vote; severity?: string; reason: string; salt: string }) => digest({ panel: v.panel, reviewer: v.reviewer, vote: v.vote, severity: v.severity ?? null, reason: v.reason, salt: v.salt });

/** Draw reviewers deterministically from eligible testers (reputation at least `minPoints`, independent of both parties), seeded by the finding commit: anyone can redo the draw. */
export function drawPanel(entries: LedgerEntry[], finding: FindingCommit, owner: string, o: { size?: number; minPoints?: number; now?: string } = {}): { reviewers: string[]; seed: string; eligible: number } {
  const size = o.size ?? 5, min = o.minPoints ?? 10;
  const candidates = [...new Set(networkStatements(entries).map((s) => signerOf(s)).filter(Boolean) as string[])]
    .filter((k) => k !== owner && k !== finding.tester && testerReputation(entries, k, o.now).points >= min).sort();
  const seed = digest({ finding: finding.id, commitment: finding.commitment });
  const ranked = candidates.map((k) => ({ k, r: digest({ seed, k }) })).sort((a, b) => a.r.localeCompare(b.r)).slice(0, size).map((x) => x.k);
  return { reviewers: ranked, seed, eligible: candidates.length };
}
export function openPanel(finding: FindingCommit, reviewers: string[], seed: string, key: SigningKey, o: { question?: string; commitDays?: number; revealDays?: number; now?: Date } = {}): PanelOpen {
  if (reviewers.length < 3 || reviewers.length % 2 === 0) throw new Error("a panel needs an odd number of reviewers, at least 3");
  const now = o.now ?? new Date();
  const body = { statementFormat: "0.1" as const, type: "panel-open" as const, at: now.toISOString(), subject: finding.subject, finding: finding.id, question: o.question ?? "Is this finding valid, at the severity claimed?",
    reviewers, seed, commitBy: new Date(now.getTime() + (o.commitDays ?? 7) * DAY).toISOString(), revealBy: new Date(now.getTime() + ((o.commitDays ?? 7) + (o.revealDays ?? 3)) * DAY).toISOString() };
  return signDocument({ ...body, id: idOf("pnl_", body) }, key) as PanelOpen;
}
export function castVote(panel: PanelOpen, v: { vote: Vote; severity?: FindingFile["severity"]; reason: string; salt: string }, key: SigningKey): { vote: PanelVote; reveal: PanelReveal } {
  if (!panel.reviewers.includes(key.kid)) throw new Error("you are not a reviewer on this panel");
  const full = { panel: panel.id, reviewer: key.kid, ...v };
  const vote = signDocument({ statementFormat: "0.1", type: "panel-vote", at: nowIso(), subject: panel.subject, panel: panel.id, reviewer: key.kid, commitment: voteCommitment(full) }, key) as PanelVote;
  const reveal = signDocument({ statementFormat: "0.1", type: "panel-reveal", at: nowIso(), subject: panel.subject, ...full }, key) as PanelReveal;
  return { vote, reveal };
}
/** Count a panel from the ledger: a reveal counts only if the same reviewer committed first, before the commit deadline, and the reveal matches. */
export function tallyPanel(entries: LedgerEntry[], panelId: string): Omit<PanelDecision, "statementFormat" | "type" | "at" | "signature" | "subject"> & { problems: string[] } {
  const st = networkStatements(entries);
  const panel = st.find((s) => s.type === "panel-open" && (s as PanelOpen).id === panelId) as PanelOpen | undefined;
  if (!panel) throw new Error(`panel ${panelId} is not in the ledger`);
  const problems: string[] = []; const commits = new Map<string, PanelVote>(); const counted: PanelReveal[] = [];
  for (const s of st) {
    if (s.type === "panel-vote" && (s as PanelVote).panel === panelId) { const v = s as PanelVote;
      if (!panel.reviewers.includes(v.reviewer)) problems.push(`vote from a non-reviewer ignored`); else if (v.at > panel.commitBy) problems.push(`late vote from ${v.reviewer.slice(0, 20)}\u2026 ignored`); else if (!commits.has(v.reviewer)) commits.set(v.reviewer, v); }
    if (s.type === "panel-reveal" && (s as PanelReveal).panel === panelId) { const r = s as PanelReveal; const c = commits.get(r.reviewer);
      if (!c) problems.push(`reveal without an earlier vote ignored`); else if (voteCommitment(r) !== c.commitment) problems.push(`reveal that does not match its vote ignored`); else if (r.at > panel.revealBy) problems.push(`late reveal ignored`); else if (!counted.some((x) => x.reviewer === r.reviewer)) counted.push(r); }
  }
  const valid = counted.filter((r) => r.vote === "valid").length, invalid = counted.filter((r) => r.vote === "invalid").length;
  const majority = Math.floor(panel.reviewers.length / 2) + 1;
  return { panel: panelId, finding: panel.finding, tally: { valid, invalid, notRevealed: panel.reviewers.length - counted.length }, decision: valid >= majority ? "valid" : invalid >= majority ? "invalid" : "no-decision", reveals: counted.map((r) => digest(r)), problems };
}
export function decidePanel(entries: LedgerEntry[], panelId: string, key: SigningKey): PanelDecision {
  const t = tallyPanel(entries, panelId); const { problems: _p, ...rest } = t;
  const panel = networkStatements(entries).find((s) => s.type === "panel-open" && (s as PanelOpen).id === panelId) as PanelOpen;
  return signDocument({ statementFormat: "0.1", type: "panel-decision", at: nowIso(), subject: panel.subject, ...rest }, key) as PanelDecision;
}

// ---------------------------------------------------------------- accredited reviews (L3)
export interface Review extends Base { type: "review"; reviewer: { id: string; name: string; accreditation: string }; scope: string; outcome: "passed" | "failed"; validUntil: string; report?: string }
export const createReview = (o: { name: string; accreditation: string; subject: Subject; scope: string; outcome: "passed" | "failed"; validUntil: string; report?: string }, key: SigningKey): Review =>
  signDocument({ statementFormat: "0.1", type: "review", at: nowIso(), subject: o.subject, reviewer: { id: key.kid, name: o.name, accreditation: o.accreditation }, scope: o.scope, outcome: o.outcome, validUntil: o.validUntil, ...(o.report ? { report: o.report } : {}) }, key) as Review;

// ---------------------------------------------------------------- checking statements (used by the ledger)
export type NetworkStatement = Reproduction | Invitation | Programme | FindingCommit | FindingReveal | FindingResponse | PanelOpen | PanelVote | PanelReveal | PanelDecision | Review;
const signerOf = (s: { signature?: Signature }) => s.signature?.kid;
/** Validate a network statement on its own (signature and type rules). Cross-statement rules are applied when reading the ledger. */
export function checkNetworkStatement(s: unknown): { ok: true; signer: string; subject: Subject } | { ok: false; reason: string } {
  const st = s as NetworkStatement;
  if (!st || st.statementFormat !== "0.1" || !(NETWORK_TYPES as readonly string[]).includes(st.type)) return { ok: false, reason: "not a Saktum network statement" };
  const v = verifyDocument(st as never);
  if (!v.valid) return { ok: false, reason: `signature not valid (${v.reason})` };
  const k = v.kid!; const fail = (reason: string) => ({ ok: false as const, reason });
  switch (st.type) {
    case "reproduction": if (st.mine.signer !== k) return fail("a reproduction must be signed by the reproducer"); if (st.original.signer === k) return fail("a publisher cannot reproduce its own result"); break;
    case "invitation": if (st.owner.id !== k) return fail("an invitation must be signed by its owner"); break;
    case "programme": if (st.sponsor.id !== k || st.invitation.owner.id !== k) return fail("a programme must be signed by its sponsor, who owns the invitation");
      if (st.affectsGrade !== false) return fail("sponsored testing never changes the grade (affectsGrade must be false)");
      if (st.rewards?.paidBy !== "sponsor, outside Saktum") return fail("rewards are paid by the sponsor, outside Saktum");
      if (!checkInvitation(st.invitation, undefined, st.invitation.window.from).ok) return fail("the programme's invitation is not validly signed"); break;
    case "finding-commit": if (st.tester !== k) return fail("a finding must be committed by its tester"); break;
    case "finding-reveal": if (commitmentOf(st.content) === undefined) return fail("empty finding"); break;
    case "panel-vote": case "panel-reveal": if (st.reviewer !== k) return fail("a vote must be signed by its reviewer"); break;
    case "review": if (st.reviewer.id !== k) return fail("a review must be signed by its reviewer"); break;
  }
  return { ok: true, signer: k, subject: st.subject ?? { server: `${st.type}:${k.slice(0, 32)}` } };
}
export const networkStatements = (entries: LedgerEntry[]): NetworkStatement[] =>
  entries.map((e) => e.statement as unknown as NetworkStatement).filter((s) => s && (NETWORK_TYPES as readonly string[]).includes(s.type));

// ---------------------------------------------------------------- assurance (computed, never claimed)
export interface Assurance { level: "L0" | "L1" | "L2" | "L3" | "L4"; label: string; basis: string[]; independentReproducers: number; disagreements: { by: string; at: string; differences: number; resolved: boolean }[]; lastVerified?: string; sponsored: number }
const LABELS = { L0: "No signed result", L1: "Self-tested", L2: "Independently reproduced", L3: "Accredited review", L4: "Continuously verified" } as const;
/** Assurance for a tool version (by tools fingerprint, or server name), from the ledger. `accredited` lists reviewer keys you accept for L3. */
export function assuranceFor(entries: LedgerEntry[], q: { toolsFingerprint?: string; server?: string; publisher?: string }, o: { now?: string; accredited?: string[] } = {}): Assurance {
  const now = o.now ?? nowIso();
  const match = (s: { toolsFingerprint?: string; server?: string } | undefined) => !!s && (q.toolsFingerprint ? s.toolsFingerprint === q.toolsFingerprint : s.server === q.server);
  const selfAtt = entries.filter((e) => e.attestation && match(e.subject));
  const publishers = new Set([...(q.publisher ? [q.publisher] : []), ...selfAtt.map((e) => e.signer)]);
  const st = networkStatements(entries);
  const reps = st.filter((s): s is Reproduction => s.type === "reproduction" && match({ toolsFingerprint: s.original.toolsFingerprint, server: s.subject?.server }));
  for (const r of reps) publishers.add(r.original.signer);
  const orgOf = new Map(reps.map((r) => [r.mine.signer, r.organisation]));
  const independent = (r: Reproduction) => !publishers.has(r.mine.signer) && !(r.organisation && [...publishers].some((p) => orgOf.get(p) === r.organisation));
  const good = reps.filter((r) => r.verdict === "reproduced" && independent(r));
  const fresh = good.filter((r) => days(r.at, now) <= REPRODUCTION_FRESH_DAYS);
  const disagreements = reps.filter((r) => r.verdict === "not-reproduced" && independent(r)).map((r) => ({ by: r.mine.signer, at: r.at, differences: r.comparison.disagree,
    resolved: good.some((g) => g.at > r.at) }));
  const open = disagreements.filter((d) => !d.resolved);
  const reviews = st.filter((s): s is Review => s.type === "review" && match(s.subject) && s.outcome === "passed" && s.validUntil >= now.slice(0, 10) && (o.accredited ?? []).includes(s.reviewer.id));
  const basis: string[] = []; let level: Assurance["level"] = selfAtt.length || reps.length ? "L1" : "L0";
  if (level === "L1") basis.push(selfAtt.length ? `${selfAtt.length} self-signed result(s) from the publisher` : "the publisher's self-signed result (cited by reproductions)");
  const reproducers = new Set(fresh.map((r) => r.mine.signer));
  if (fresh.length && !open.length) { level = "L2"; basis.push(`independently reproduced by ${reproducers.size} other part${reproducers.size === 1 ? "y" : "ies"} in the last ${REPRODUCTION_FRESH_DAYS} days`); }
  if (open.length) basis.push(`${open.length} open disagreement(s): an independent rerun saw different results`);
  if (level === "L2" && reviews.length) { level = "L3"; basis.push(`accredited review by ${reviews.map((r) => r.reviewer.name).join(", ")}`); }
  const spaced = good.filter((r) => days(r.at, now) <= 90).map((r) => r.at).sort();
  const spread = spaced.length >= 3 && days(spaced[0]!, spaced[spaced.length - 1]!) >= 40 && fresh.length > 0;
  const span = spread ? Math.round(days(spaced[0]!, spaced[spaced.length - 1]!)) : 0;
  if (level === "L3" && spread) { level = "L4"; basis.push(`reproduced ${spaced.length} times over ${span} days in the last 90`); }
  else if (level === "L2" && spread) basis.push(`reproduced ${spaced.length} times over ${span} days (continuous verification also needs an accredited review)`);
  const sponsored = good.filter((r) => r.programme).length;
  if (sponsored) basis.push(`${sponsored} reproduction(s) came from a programme the publisher sponsored (labelled; never changes the grade)`);
  return { level, label: LABELS[level], basis, independentReproducers: reproducers.size, disagreements, ...(good.length ? { lastVerified: good.map((r) => r.at).sort().pop()! } : {}), sponsored };
}

// ---------------------------------------------------------------- reputation (public, deterministic, no token)
export interface Reputation { tester: string; points: number; level: "New" | "Contributor" | "Trusted" | "Senior"; reproductions: number; confirmedReproductions: number; findings: number; confirmedFindings: number; rejectedFindings: number; panels: number; panelsWithMajority: number }
const SEV_POINTS = { critical: 40, high: 25, medium: 10, low: 5 } as const;
/** Reputation from the ledger alone: anyone recomputes the same number. Points: 10 per confirmed reproduction, 2 per other
 *  reproduction, severity points per confirmed finding, -15 per rejected finding, 5 per panel served, +3 when on the majority. */
export function testerReputation(entries: LedgerEntry[], kid: string, now = nowIso()): Reputation {
  const st = networkStatements(entries).filter((s) => s.at <= now);
  const reps = st.filter((s): s is Reproduction => s.type === "reproduction" && s.mine.signer === kid);
  const confirmedReps = reps.filter((r) => r.verdict === "reproduced" || (r.verdict === "not-reproduced" && st.some((o) => o.type === "reproduction" && (o as Reproduction).mine.signer !== kid && (o as Reproduction).original.resultDigest === r.original.resultDigest && (o as Reproduction).verdict === "not-reproduced")));
  const commits = st.filter((s): s is FindingCommit => s.type === "finding-commit" && s.tester === kid);
  const statusOf = (c: FindingCommit) => findingStatus(entries, c.id, now).status;
  const confirmed = commits.filter((c) => ["confirmed", "fixed"].includes(statusOf(c))), rejected = commits.filter((c) => statusOf(c) === "rejected");
  const panels = st.filter((s): s is PanelOpen => s.type === "panel-open" && s.reviewers.includes(kid));
  let served = 0, majority = 0;
  for (const p of panels) { const r = st.find((s) => s.type === "panel-reveal" && (s as PanelReveal).panel === p.id && (s as PanelReveal).reviewer === kid) as PanelReveal | undefined; if (!r) continue; served++;
    const d = st.find((s) => s.type === "panel-decision" && (s as PanelDecision).panel === p.id) as PanelDecision | undefined; if (d && d.decision === r.vote) majority++; }
  const points = confirmedReps.length * 10 + (reps.length - confirmedReps.length) * 2 + confirmed.reduce((n, c) => n + SEV_POINTS[c.severity], 0) - rejected.length * 15 + served * 5 + majority * 3;
  const level = points >= 500 ? "Senior" : points >= 150 ? "Trusted" : points >= 30 ? "Contributor" : "New";
  return { tester: kid, points: Math.max(0, points), level, reproductions: reps.length, confirmedReproductions: confirmedReps.length, findings: commits.length, confirmedFindings: confirmed.length, rejectedFindings: rejected.length, panels: panels.length, panelsWithMajority: majority };
}

// ---------------------------------------------------------------- finding status and the disclosure clock
export interface FindingStatus { finding: string; status: "reported" | "confirmed" | "disputed" | "rejected" | "duplicate" | "fixed"; severity: string; reportedAt: string; disclosureDue: string; published: boolean; overdue: boolean; duplicateOf?: string; fixedIn?: string; panel?: string }
export function findingStatus(entries: LedgerEntry[], id: string, now = nowIso()): FindingStatus {
  const st = networkStatements(entries);
  const c = st.find((s) => s.type === "finding-commit" && (s as FindingCommit).id === id) as FindingCommit | undefined;
  if (!c) throw new Error(`finding ${id} is not in the ledger`);
  const owner = findingOwners(entries, c);
  const responses = st.filter((s): s is FindingResponse => s.type === "finding-response" && s.finding === id && owner.has(signerOf(s) ?? ""));
  const panel = st.find((s) => s.type === "panel-open" && (s as PanelOpen).finding === id) as PanelOpen | undefined;
  const decision = panel && st.find((s) => s.type === "panel-decision" && (s as PanelDecision).panel === panel.id) as PanelDecision | undefined;
  const last = responses[responses.length - 1];
  let status: FindingStatus["status"] = "reported";
  if (last) status = last.decision === "acknowledged" ? "confirmed" : last.decision === "fixed" ? "fixed" : last.decision === "duplicate" ? "duplicate" : "disputed";
  if (decision && status !== "fixed") status = decision.decision === "valid" ? "confirmed" : decision.decision === "invalid" ? "rejected" : status;
  if (status === "duplicate" && last?.duplicateOf) { const orig = st.find((s) => s.type === "finding-commit" && (s as FindingCommit).id === last.duplicateOf); if (!orig || (orig as FindingCommit).at > c.at) status = "confirmed"; }
  const due = new Date(Date.parse(c.at) + DISCLOSURE_DAYS * DAY).toISOString();
  const published = st.some((s) => s.type === "finding-reveal" && (s as FindingReveal).finding === id && commitmentOf((s as FindingReveal).content) === c.commitment);
  return { finding: id, status, severity: last?.severity ?? c.severity, reportedAt: c.at, disclosureDue: due, published, overdue: !published && now > due && status !== "rejected" && status !== "duplicate",
    ...(last?.duplicateOf ? { duplicateOf: last.duplicateOf } : {}), ...(last?.fixedIn ? { fixedIn: last.fixedIn } : {}), ...(panel ? { panel: panel.id } : {}) };
}
/** Who may respond for the subject: the publisher (self-attestation signer, original signer of reproductions, or a programme sponsor). */
export function findingOwners(entries: LedgerEntry[], c: FindingCommit): Set<string> {
  const s = c.subject, owners = new Set<string>();
  const same = (x?: Subject) => !!x && !!s && (s.toolsFingerprint ? x.toolsFingerprint === s.toolsFingerprint : x.server === s.server);
  for (const e of entries) if (e.attestation && same(e.subject as Subject)) owners.add(e.signer);
  for (const st of networkStatements(entries)) { if (st.type === "programme" && same(st.subject)) owners.add(st.sponsor.id); if (st.type === "invitation" && same(st.subject)) owners.add(st.owner.id); if (st.type === "reproduction" && same(st.subject)) owners.add(st.original.signer); }
  return owners;
}
/** First valid commit wins among duplicates. */
export function findingPriority(entries: LedgerEntry[], ids: string[]): string | undefined {
  const st = networkStatements(entries).filter((s): s is FindingCommit => s.type === "finding-commit" && ids.includes(s.id));
  return st.map((s) => ({ id: s.id, seq: entries.findIndex((e) => (e.statement as unknown as FindingCommit)?.id === s.id) })).sort((a, b) => a.seq - b.seq)[0]?.id;
}
export const findingsDue = (entries: LedgerEntry[], now = nowIso()) =>
  networkStatements(entries).filter((s): s is FindingCommit => s.type === "finding-commit").map((c) => findingStatus(entries, c.id, now)).filter((f) => f.overdue);

// ---------------------------------------------------------------- the trust profile: three axes
export interface TrustProfile { grade: { grade: string | null; score: number | null; basis: string }; assurance: Assurance; trackRecord: { receipts: number; allowed: number; blocked: number; verified: boolean } | null; sponsoredEvidence: string[]; findings: { reported: number; confirmed: number; fixed: number; open: number; duplicates: number; rejected: number } }
export function trustProfile(r: { grade?: string | null; scores: { overall: number | null }; target: { toolsFingerprint?: string; serverInfo?: Record<string, unknown>; description: string }; signature?: Signature },
  entries: LedgerEntry[], o: { now?: string; accredited?: string[]; receipts?: { receipts: number; allowed: number; blocked: number; verified: boolean } } = {}): TrustProfile {
  const server = String(r.target.serverInfo?.["name"] ?? r.target.description);
  const a = assuranceFor(entries, { ...(r.target.toolsFingerprint ? { toolsFingerprint: r.target.toolsFingerprint } : { server }), ...(r.signature ? { publisher: r.signature.kid } : {}) }, o);
  const self = r.signature ? 1 : 0;
  const assurance = a.level === "L0" && self ? { ...a, level: "L1" as const, label: LABELS.L1, basis: ["the publisher's self-signed result"] } : a;
  const st = networkStatements(entries);
  const same = (x?: Subject) => !!x && (r.target.toolsFingerprint ? x.toolsFingerprint === r.target.toolsFingerprint : x.server === server);
  const progs = st.filter((s): s is Programme => s.type === "programme" && same(s.subject));
  const commits = st.filter((s): s is FindingCommit => s.type === "finding-commit" && (same(s.subject) || (!!s.subject && s.subject.server === server)));
  const fs = commits.map((c) => findingStatus(entries, c.id, o.now));
  return { grade: { grade: r.grade ?? null, score: r.scores.overall, basis: "deterministic checks, the same formula for everyone; never bought, never voted" }, assurance,
    trackRecord: o.receipts ?? null, sponsoredEvidence: progs.map((p) => `Independently tested in a programme sponsored by the publisher (${p.sponsor.name}); rewards paid by the sponsor outside Saktum; findings published after ${p.disclosureDays} days; does not change the grade`),
    findings: { reported: fs.length, confirmed: fs.filter((f) => f.status === "confirmed").length, fixed: fs.filter((f) => f.status === "fixed").length, open: fs.filter((f) => ["reported", "disputed", "confirmed"].includes(f.status)).length, duplicates: fs.filter((f) => f.status === "duplicate").length, rejected: fs.filter((f) => f.status === "rejected").length } };
}
export function trustProfileText(p: TrustProfile): string {
  const L = [`Grade        ${p.grade.grade ?? "-"}${p.grade.score !== null ? ` (${p.grade.score})` : ""}   ${p.grade.basis}`,
    `Assurance    ${p.assurance.level} ${p.assurance.label}`, ...p.assurance.basis.map((b) => `             \u00b7 ${b}`),
    `Track record ${p.trackRecord ? `${p.trackRecord.receipts} receipts \u00b7 ${p.trackRecord.allowed} allowed \u00b7 ${p.trackRecord.blocked} blocked \u00b7 chain ${p.trackRecord.verified ? "verified" : "NOT verified"}` : "no receipts given (--receipts)"}`];
  if (p.findings.reported) L.push(`Findings     ${p.findings.reported} reported \u00b7 ${p.findings.fixed} fixed \u00b7 ${p.findings.open} open${p.findings.duplicates ? ` \u00b7 ${p.findings.duplicates} duplicate` : ""}${p.findings.rejected ? ` \u00b7 ${p.findings.rejected} rejected` : ""} (by independent testers)`);
  for (const s of p.sponsoredEvidence) L.push(`Evidence     ${s}`);
  return L.join("\n");
}
