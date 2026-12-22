// Trust between companies (v0.27, brought forward from 2028): receipts signed by both companies, a comparison of two
// companies' logs, usage statements checked against receipts, a dispute summary, and a company trust centre. Saktum never
// holds or moves money: prepaid credits pay only for metered use, and providers invoice from signed usage statements.
import { canonicalize, sha256Tag, signDocument, verifyDocument, type SigningKey } from "@saktum/sign";
import { chainEntry, verifyReceipt, type Receipt, type ReceiptLogEntry } from "./receipts.js";
import { verifyAgreement, type Agreement } from "./market.js";
import { trustProfile, networkStatements, findingStatus, type TrustProfile, type FindingCommit, type Programme } from "./network.js";
import type { LedgerEntry } from "./ledger.js";
import { sanitizeText } from "./safe.js";

const digest = (x: unknown) => sha256Tag(canonicalize(x));
const bodyOf = (r: Receipt) => { const { signatures: _s, ...rest } = r; return rest; };

/** Add a second company's signature to a receipt (the other side of the call). Existing signatures must be valid. */
export function cosignReceipt(r: Receipt, key: SigningKey): Receipt {
  if (!verifyReceipt(r)) throw new Error("this receipt's existing signatures are not valid; refusing to co-sign it");
  if (r.signatures.some((s) => s.kid === key.kid)) return r;
  const { signature } = signDocument(bodyOf(r), key) as { signature: Receipt["signatures"][number] };
  return { ...r, signatures: [...r.signatures, signature] };
}
export const receiptSigners = (r: Receipt) => r.signatures.map((s) => s.kid);
/** Co-sign every receipt in a log (optionally only those for one target service) and re-chain it: the counterparty's copy. */
export function cosignLog(entries: ReceiptLogEntry[], key: SigningKey, o: { service?: string } = {}): { entries: ReceiptLogEntry[]; cosigned: number; skipped: number } {
  const out: ReceiptLogEntry[] = []; let cosigned = 0, skipped = 0;
  for (const e of entries) {
    const mine = !o.service || e.receipt.envelope.target.service === o.service;
    let receipt = e.receipt;
    if (mine) { try { receipt = cosignReceipt(e.receipt, key); cosigned++; } catch { skipped++; } } else skipped++;
    out.push(chainEntry(out[out.length - 1], receipt, e.result));
  }
  return { entries: out, cosigned, skipped };
}

export interface LogComparison { matched: number; bothSigned: number; differ: { id: string; fields: string[] }[]; onlyMine: string[]; onlyTheirs: string[]; mineVerified: boolean; theirsVerified: boolean }
/** Compare two companies' receipt logs call by call (by envelope id). The same call must have the same receipt body on both sides. */
export function compareReceiptLogs(mine: ReceiptLogEntry[], theirs: ReceiptLogEntry[]): LogComparison {
  const byId = (l: ReceiptLogEntry[]) => new Map(l.map((e) => [e.receipt.envelope.id, e]));
  const a = byId(mine), b = byId(theirs);
  const c: LogComparison = { matched: 0, bothSigned: 0, differ: [], onlyMine: [], onlyTheirs: [], mineVerified: mine.every((e) => verifyReceipt(e.receipt)), theirsVerified: theirs.every((e) => verifyReceipt(e.receipt)) };
  for (const [id, x] of a) {
    const y = b.get(id); if (!y) { c.onlyMine.push(id); continue; }
    const bx = bodyOf(x.receipt), by = bodyOf(y.receipt);
    if (digest(bx) === digest(by)) { c.matched++; if (new Set([...receiptSigners(x.receipt), ...receiptSigners(y.receipt)]).size >= 2) c.bothSigned++; }
    else c.differ.push({ id, fields: diffFields(bx as never, by as never) });
  }
  for (const id of b.keys()) if (!a.has(id)) c.onlyTheirs.push(id);
  return c;
}
function diffFields(x: Record<string, unknown>, y: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
    const a = x?.[k], b = y?.[k];
    if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a)) out.push(...diffFields(a as never, b as never, `${prefix}${k}.`));
    else if (canonicalize(a ?? null) !== canonicalize(b ?? null)) out.push(`${prefix}${k}`);
  }
  return out;
}

export interface StatementCheck { ok: boolean; signedBy?: string; problems: string[]; lines: { tool: string; calls: number; units: number }[]; totalUnits: number; recomputedUnits: number }
/** Check a provider's usage statement against the invoker's own receipts: every listed receipt exists, is metered to this agreement, and the totals add up. */
export function checkUsageStatement(statement: { agreement: string; receipts: string[]; lines: { tool: string; calls: number; tokens: number }[]; totalTokens: number; signature?: { kid: string } }, entries: ReceiptLogEntry[], a?: Agreement): StatementCheck {
  const problems: string[] = []; const v = statement.signature ? verifyDocument(statement as never) : { valid: false, reason: "not signed" };
  if (!v.valid) problems.push(`the statement's signature is not valid (${(v as { reason?: string }).reason})`);
  if (a && v.valid && v.kid !== a.provider.id) problems.push("the statement is not signed by the agreement's provider");
  if (a && statement.agreement !== a.id) problems.push("the statement is for a different agreement");
  const byHash = new Map(entries.map((e) => [e.entryHash, e]));
  let units = 0;
  for (const h of statement.receipts) { const e = byHash.get(h); if (!e) { problems.push(`receipt ${h.slice(0, 19)}\u2026 is not in your log`); continue; }
    if (e.result.metering?.agreement !== statement.agreement) problems.push(`receipt ${h.slice(0, 19)}\u2026 is not metered to this agreement`); units += e.result.metering?.tokens ?? 0; }
  const mine = entries.filter((e) => e.result.metering?.agreement === statement.agreement).map((e) => e.entryHash);
  const missing = mine.filter((h) => !statement.receipts.includes(h)); if (missing.length) problems.push(`${missing.length} of your metered receipts are not on the statement (in your favour or an omission)`);
  if (units !== statement.totalTokens) problems.push(`the statement says ${statement.totalTokens} credits, your receipts add up to ${units}`);
  return { ok: problems.length === 0, ...(v.valid ? { signedBy: (v as { kid?: string }).kid } : {}), problems, lines: statement.lines.map((l) => ({ tool: l.tool, calls: l.calls, units: l.tokens })), totalUnits: statement.totalTokens, recomputedUnits: units };
}

export interface DisputeSummary { disputeFormat: "0.1"; claim: string; raisedBy: string; agreement?: { id: string; provider: string; invoker: string; valid: boolean; reason?: string };
  receipts: { mine: number; theirs?: number; comparison?: LogComparison }; statement?: StatementCheck; findings: string[]; createdAt: string }
/** What the evidence says about a disagreement between two companies. Every line points to signed evidence either side can recheck. */
export function disputeSummary(o: { claim: string; raisedBy: string; agreement?: Agreement; mine: ReceiptLogEntry[]; theirs?: ReceiptLogEntry[]; statement?: Parameters<typeof checkUsageStatement>[0] }): DisputeSummary {
  const f: string[] = [];
  const av = o.agreement ? verifyAgreement(o.agreement) : undefined;
  if (o.agreement) f.push(av!.valid ? `The agreement ${o.agreement.id} is signed by both companies and in force.` : `The agreement does not verify: ${av!.reason}.`);
  const mineOk = o.mine.every((e) => verifyReceipt(e.receipt));
  f.push(`${o.mine.length} receipts from ${o.raisedBy}: signatures ${mineOk ? "valid" : "NOT all valid"}.`);
  const cmp = o.theirs ? compareReceiptLogs(o.mine, o.theirs) : undefined;
  if (cmp) { f.push(`${cmp.matched} calls match on both sides (${cmp.bothSigned} signed by both companies).`);
    if (cmp.differ.length) f.push(`${cmp.differ.length} calls differ between the two logs (${[...new Set(cmp.differ.flatMap((d) => d.fields))].slice(0, 4).join(", ")}).`);
    if (cmp.onlyMine.length) f.push(`${cmp.onlyMine.length} calls appear only in ${o.raisedBy}'s log.`); if (cmp.onlyTheirs.length) f.push(`${cmp.onlyTheirs.length} calls appear only in the other company's log.`); }
  const sc = o.statement ? checkUsageStatement(o.statement, o.mine, o.agreement) : undefined;
  if (sc) f.push(sc.ok ? `The usage statement matches the receipts (${sc.totalUnits} credits).` : `The usage statement does not match the receipts: ${sc.problems.slice(0, 3).join("; ")}.`);
  return { disputeFormat: "0.1", claim: sanitizeText(o.claim, 500), raisedBy: sanitizeText(o.raisedBy, 120), ...(o.agreement ? { agreement: { id: o.agreement.id, provider: o.agreement.provider.name, invoker: o.agreement.invoker.name, valid: av!.valid, ...(av!.reason ? { reason: av!.reason } : {}) } } : {}),
    receipts: { mine: o.mine.length, ...(o.theirs ? { theirs: o.theirs.length } : {}), ...(cmp ? { comparison: cmp } : {}) }, ...(sc ? { statement: sc } : {}), findings: f, createdAt: new Date().toISOString() };
}

// ---------------------------------------------------------------- the company trust centre
export interface TrustCentre { trustCentreFormat: "0.1"; organisation: string; generatedAt: string;
  servers: { name: string; version?: string; profile: TrustProfile; resultDigest: string }[];
  agreements: { id: string; counterparty: string; role: "provider" | "invoker"; purpose: string; validUntil: string; verified: boolean }[];
  findings: { id: string; server: string; severity: string; status: string; reportedAt: string; published: boolean; title?: string }[];
  programmes: { id: string; server: string; status: string; disclosureDays: number }[]; anchors: number; note: string }
export function trustCentreData(o: { organisation: string; results: { grade?: string | null; scores: { overall: number | null }; target: { toolsFingerprint?: string; serverInfo?: Record<string, unknown>; description: string }; signature?: { kid: string; alg: "EdDSA"; jws: string } }[];
  entries: LedgerEntry[]; agreements?: Agreement[]; me?: string[]; accredited?: string[]; receipts?: { receipts: number; allowed: number; blocked: number; verified: boolean }; now?: string }): TrustCentre {
  const me = new Set(o.me ?? o.results.map((r) => r.signature?.kid).filter(Boolean) as string[]);
  const servers = o.results.map((r) => ({ name: sanitizeText(String(r.target.serverInfo?.["name"] ?? r.target.description), 120), ...(r.target.serverInfo?.["version"] ? { version: String(r.target.serverInfo["version"]) } : {}),
    profile: trustProfile(r, o.entries, { ...(o.now ? { now: o.now } : {}), ...(o.accredited ? { accredited: o.accredited } : {}), ...(o.receipts ? { receipts: o.receipts } : {}) }), resultDigest: digest(r) }));
  const names = new Set(servers.map((s) => s.name)); const fps = new Set(o.results.map((r) => r.target.toolsFingerprint).filter(Boolean));
  const st = networkStatements(o.entries);
  const ours = (s?: { server: string; toolsFingerprint?: string }) => !!s && (names.has(s.server) || (!!s.toolsFingerprint && fps.has(s.toolsFingerprint)));
  const findings = st.filter((s): s is FindingCommit => s.type === "finding-commit" && ours(s.subject)).map((c) => { const fs = findingStatus(o.entries, c.id, o.now);
    const rev = st.find((s) => s.type === "finding-reveal" && (s as { finding: string }).finding === c.id) as { content: { title: string } } | undefined;
    return { id: c.id, server: c.subject!.server, severity: fs.severity, status: fs.status, reportedAt: c.at, published: fs.published, ...(fs.published && rev ? { title: sanitizeText(rev.content.title, 200) } : {}) }; });
  const programmes = st.filter((s): s is Programme => s.type === "programme" && ours(s.subject)).map((p) => ({ id: p.id, server: p.subject!.server, status: p.status, disclosureDays: p.disclosureDays }));
  const agreements = (o.agreements ?? []).map((a) => { const role = me.has(a.provider.id) ? "provider" as const : "invoker" as const;
    return { id: a.id, counterparty: sanitizeText(role === "provider" ? a.invoker.name : a.provider.name, 120), role, purpose: sanitizeText(a.purpose, 200), validUntil: a.validUntil, verified: verifyAgreement(a).valid }; });
  const anchors = o.entries.filter((e) => e.statement?.type === "anchor" && me.has(e.signer)).length;
  return { trustCentreFormat: "0.1", organisation: sanitizeText(o.organisation, 120), generatedAt: o.now ?? new Date().toISOString(), servers, agreements, findings, programmes, anchors,
    note: "Built from signed evidence: results, the public ledger and agreements. Grades are deterministic; assurance is computed from who else checked; rates and finding details stay private until disclosure." };
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function trustCentreHtml(t: TrustCentre): string {
  const lvl = (l: string) => `<span class="lv ${esc(l)}">${esc(l)}</span>`;
  const rows = t.servers.map((s) => `<tr><td><b>${esc(s.name)}</b>${s.version ? ` <small>${esc(s.version)}</small>` : ""}</td><td class="g">${esc(s.profile.grade.grade ?? "-")}</td><td>${lvl(s.profile.assurance.level)} ${esc(s.profile.assurance.label)}<br><small>${s.profile.assurance.basis.map(esc).join("<br>")}</small></td><td>${s.profile.trackRecord ? `${s.profile.trackRecord.receipts} receipts, ${s.profile.trackRecord.blocked} blocked` : "<small>not shared</small>"}</td><td>${s.profile.findings.reported ? `${s.profile.findings.fixed} fixed / ${s.profile.findings.reported}` : "none reported"}</td></tr>`).join("");
  const ag = t.agreements.map((a) => `<tr><td>${esc(a.counterparty)}</td><td>${esc(a.role)}</td><td>${esc(a.purpose)}</td><td>${esc(a.validUntil)}</td><td>${a.verified ? "\u2713 signed by both" : "\u2717 not valid"}</td></tr>`).join("");
  const fi = t.findings.map((f) => `<tr><td>${esc(f.server)}</td><td>${esc(f.severity)}</td><td>${esc(f.status)}</td><td>${esc(f.reportedAt.slice(0, 10))}</td><td>${f.published ? esc(f.title ?? "published") : "<small>private until disclosure</small>"}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.organisation)}: trust centre</title>
<style>body{font:15px/1.55 system-ui,sans-serif;margin:0;color:#1f2430;background:#fafaf7}main{max-width:980px;margin:0 auto;padding:28px 20px}h1{margin:0 0 4px}h2{margin:28px 0 8px;font-size:18px}
table{border-collapse:collapse;width:100%;background:#fff;border:1px solid #e5e3dc;border-radius:12px;overflow:hidden}td,th{padding:9px 12px;border-bottom:1px solid #eeece6;text-align:left;vertical-align:top}th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#6b6f7a;background:#f4f3ee}
.g{font-weight:800;font-size:20px}.lv{display:inline-block;padding:2px 8px;border-radius:999px;font-weight:700;font-size:12px;background:#eee}.L2,.L3,.L4{background:#ccfbf1;color:#115e59}.L1{background:#ede9fe;color:#5b21b6}small{color:#6b6f7a}.note{color:#6b6f7a;font-size:13px}
.axes{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:14px 0}.axes div{background:#fff;border:1px solid #e5e3dc;border-radius:12px;padding:12px}</style></head><body><main>
<h1>${esc(t.organisation)}</h1><p class="note">Trust centre generated ${esc(t.generatedAt.slice(0, 10))} by Saktum from signed evidence. Check any of it yourself: <code>saktum verify-pack</code> on this folder, and <code>saktum ledger verify</code>.</p>
<div class="axes"><div><b>Grade</b><br><small>How good: deterministic checks, the same for everyone; never bought.</small></div><div><b>Assurance</b><br><small>Who checked it besides us: L1 self-tested, L2 independently reproduced, L3 accredited review, L4 continuous.</small></div><div><b>Track record</b><br><small>How it behaved: signed, chained receipts.</small></div></div>
<h2>Our agent tools</h2><table><tr><th>Server</th><th>Grade</th><th>Assurance</th><th>Track record</th><th>Findings</th></tr>${rows || `<tr><td colspan="5">No results.</td></tr>`}</table>
<h2>Agreements in force</h2><table><tr><th>With</th><th>Our role</th><th>Purpose</th><th>Valid until</th><th>Signatures</th></tr>${ag || `<tr><td colspan="5">None shared.</td></tr>`}</table>
<h2>Findings reported by independent testers</h2><table><tr><th>Server</th><th>Severity</th><th>Status</th><th>Reported</th><th>Details</th></tr>${fi || `<tr><td colspan="5">None reported.</td></tr>`}</table>
${t.programmes.length ? `<h2>Sponsored testing</h2><p>${t.programmes.map((p) => `${esc(p.server)}: programme ${esc(p.status)}; findings published after ${p.disclosureDays} days. Rewards are paid by us, outside Saktum; it never changes a grade.`).join("<br>")}</p>` : ""}
<p class="note">${esc(t.note)} Receipt-log checkpoints anchored in the public ledger: ${t.anchors}.</p></main></body></html>\n`;
}
