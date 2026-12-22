// v0.24 (Sprint 3, design-partner ready):
//  1. Re-attestation: attestations carry a validUntil date (90 days by default), a badge shows the days left, and CI
//     can fail when one has lapsed, so a passport stays fresh (the Let's Encrypt idea: short-lived, renewed by automation).
//  2. Security-review pack: what a buyer's security review asks of an MCP server or agent vendor, answered only from
//     evidence; everything else is marked for the vendor to answer, never guessed.
//  3. Pilot kit: an organisation baseline and a health check for a design-partner pilot.
import { sanitizeText } from "./safe.js";
import type { Attestation } from "./provider.js";
import type { Result } from "./types.js";
import type { TeamView } from "./v023.js";
import type { ReceiptLogEntry } from "./receipts.js";

/* ------------------------------------------------------------------ 1. re-attestation --------------------------- */

export const DEFAULT_VALID_DAYS = 90, RENEW_WITHIN_DAYS = 30;
export function withValidity<T extends Attestation>(att: T, days = DEFAULT_VALID_DAYS): T & { validUntil: string } {
  if (!Number.isInteger(days) || days < 1 || days > 366) throw new Error("--valid-days must be a whole number from 1 to 366");
  const from = Date.parse(att.checkedAt); const base = Number.isFinite(from) ? from : Date.now();
  return { ...att, validUntil: new Date(base + days * 86_400_000).toISOString() };
}
export interface Validity { state: "valid" | "renew" | "expired" | "no-expiry"; daysLeft?: number; validUntil?: string }
export function attestationValidity(att: { validUntil?: string }, now = new Date(), renewWithin = RENEW_WITHIN_DAYS): Validity {
  if (!att.validUntil) return { state: "no-expiry" };
  const left = Math.floor((Date.parse(att.validUntil) - now.getTime()) / 86_400_000);
  return { state: left < 0 ? "expired" : left <= renewWithin ? "renew" : "valid", daysLeft: left, validUntil: att.validUntil };
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** A README badge: grades plus how long the attestation is still valid (green, amber within 30 days, grey when lapsed). */
export function attestationBadgeSvg(att: Attestation & { validUntil?: string }, now = new Date()): string {
  const v = attestationValidity(att, now); const c = att.claims;
  const right = v.state === "expired" ? "attestation expired" : `trust ${c.trustGrade ?? "-"} · readiness ${c.readinessGrade ?? "-"}${v.daysLeft !== undefined ? ` · ${v.daysLeft} d left` : ""}`;
  const colour = v.state === "expired" ? "#757575" : v.state === "renew" ? "#ef6c00" : "#2e7d32";
  const lw = 52, rw = 7 * right.length + 14, w = lw + rw;
  const title = esc(`Saktum attestation for ${att.subject.server}: ${right}; checked ${att.checkedAt.slice(0, 10)}${v.validUntil ? `, valid until ${v.validUntil.slice(0, 10)}` : ""}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${title}"><title>${title}</title>`
    + `<rect width="${lw}" height="20" fill="#3b2e8c"/><rect x="${lw}" width="${rw}" height="20" fill="${colour}"/>`
    + `<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11"><text x="8" y="14">saktum</text><text x="${lw + 7}" y="14">${esc(right)}</text></g></svg>\n`;
}

/* ------------------------------------------------------------------ 2. security-review pack ---------------------- */

export interface ReviewAnswer { area: string; question: string; answer: string; source: "evidence" | "vendor" }
export interface ReviewInputs {
  receipts?: { logs: number; verifiedLogs: number; calls: number; blocked: number; asked: number };
  mandate?: { agent: string; owner?: string; servers?: string[]; tools?: string[]; destructive: boolean; approveAbove?: string; countersigned: boolean; expires: string };
  exposure?: { machine: string; level: string; servers: number; governed: number; story?: string };
  /** v0.27: the computed assurance level (L1–L4) from a trust ledger, when one was given. */
  assurance?: string;
}
const VENDOR = "For the vendor to answer: not something a check can show.";
/** Answers to the questions a security review asks, from the signed result and any evidence given. Nothing is guessed. */
export function reviewAnswers(r: Result, x: ReviewInputs = {}): ReviewAnswer[] {
  const a: ReviewAnswer[] = []; const ev = (area: string, question: string, answer: string) => a.push({ area, question, answer, source: "evidence" });
  const vendor = (area: string, question: string, hint = "") => a.push({ area, question, answer: `${VENDOR}${hint ? ` ${hint}` : ""}`, source: "vendor" });
  const scored = r.findings.filter((f) => f.scored && !f.suppressed);
  const byPack = (p: string) => scored.filter((f) => f.pack === p);
  const failed = (p: string) => byPack(p).filter((f) => f.status === "fail");
  const name = sanitizeText(String((r.target.serverInfo as { name?: string } | undefined)?.name ?? r.target.description), 120);
  ev("Overview", "What was reviewed?", `${name}${(r.target.serverInfo as { version?: string } | undefined)?.version ? ` ${sanitizeText(String((r.target.serverInfo as { version?: string }).version), 30)}` : ""}, over ${r.target.transport}, with ${r.target.toolCount ?? 0} tool(s); checked with Saktum ${r.tool.version} on ${r.run.startedAt.slice(0, 10)}.`);
  ev("Overview", "How did it score?", `Trust ${r.grade ?? "not graded"}${r.scores.overall !== null ? ` (${r.scores.overall}/100)` : ""}; agent readiness ${r.readiness?.grade ?? "not graded"}. ${r.coverage ? `${r.coverage.trustChecksRun} scored trust checks ran.` : ""}`.trim());
  if (r.riskTier) ev("Overview", "How much care does it need?", `${r.riskTier.tier} (${sanitizeText(r.riskTier.label, 80)}): ${r.riskTier.reasons.map((x) => sanitizeText(x, 120)).join("; ")}. ${sanitizeText(r.riskTier.requirement, 200)}`);
  const sec = failed("security");
  ev("Security", "Are there known security weaknesses?", byPack("security").length ? (sec.length ? `${sec.length} security check(s) failed: ${sec.map((f) => sanitizeText(f.title, 100)).join("; ")}. Each has a fix in the security packet.` : `None of the ${byPack("security").length} security checks that ran failed (OWASP MCP Top 10 coverage is in the packet).`) : "No security checks ran in this result.");
  const auth = [...byPack("auth"), ...byPack("sign-in")];
  if (r.target.transport === "stdio") ev("Authentication", "How do callers sign in?", "It runs locally over standard input and output: there is no network sign-in; access is whatever the host program has.");
  else ev("Authentication", "How do callers sign in?", auth.length ? (auth.some((f) => f.status === "fail") ? `Sign-in checks failed: ${auth.filter((f) => f.status === "fail").map((f) => sanitizeText(f.title, 100)).join("; ")}.` : `All ${auth.length} sign-in checks passed (OAuth discovery, protected-resource metadata and token handling, as applicable).`) : "Sign-in was not checked in this result (run the check against the remote address).");
  const caps = r.capabilities;
  if (caps) ev("Capabilities", "What can its tools do?", `${caps.capabilities.map((c) => `${sanitizeText(c.label, 40)} (${c.basis})`).join(", ") || "nothing risky identified"}${caps.lethalTrifecta ? ". Warning: it combines untrusted input, private data and a way to send data out (the lethal trifecta)." : "."}`);
  ev("Supply chain", "Is what was reviewed pinned?", r.target.toolsFingerprint ? `Tool definitions fingerprint ${sanitizeText(r.target.toolsFingerprint, 80)}. Any change shows with: saktum diff <lock> -- <server>.` : "No tools fingerprint in this result.");
  if (x.receipts) ev("Logging and audit", "Is every action recorded?", `Yes: ${x.receipts.calls} call(s) in ${x.receipts.logs} signed, hash-chained receipt log(s); ${x.receipts.verifiedLogs} of ${x.receipts.logs} verify. ${x.receipts.blocked} were blocked and ${x.receipts.asked} sent to a person.`);
  else vendor("Logging and audit", "Is every action recorded?", "With Saktum in front of it, every call is a signed receipt: add --receipts to this pack.");
  if (x.mandate) ev("Access control", "What is the agent allowed to do?", `${sanitizeText(x.mandate.agent, 60)}${x.mandate.owner ? `, owned by ${sanitizeText(x.mandate.owner, 60)}` : ""}: ${x.mandate.servers?.length ? `servers ${x.mandate.servers.join(", ")}` : "any server"}; ${x.mandate.tools?.length ? `tools ${x.mandate.tools.slice(0, 8).join(", ")}` : "any tool"}; destructive actions ${x.mandate.destructive ? "allowed" : "not allowed"}${x.mandate.approveAbove ? `; a person approves above ${x.mandate.approveAbove}` : ""}. Mandate ${x.mandate.countersigned ? "countersigned by the operator" : "signed by its owner only"}, expires ${x.mandate.expires}.`);
  else vendor("Access control", "What is the agent allowed to do?", "A signed mandate answers this: add --mandate.");
  if (x.exposure) ev("Deployment", "What else can the agent reach where it runs?", `${sanitizeText(x.exposure.machine, 60)}: ${x.exposure.level} exposure; ${x.exposure.servers} MCP server(s), ${x.exposure.governed} governed by Saktum. ${sanitizeText(x.exposure.story ?? "", 200)}`.trim());
  vendor("Data handling", "What data leaves the server, to where, and how long is it kept?");
  vendor("Hosting", "Where is it hosted, and which sub-processors see data?");
  vendor("Incident response", "How are security incidents reported and handled?");
  vendor("Certifications", "Which certifications or audits apply (for example SOC 2, ISO 27001)?", "Saktum does not certify vendors.");
  return a;
}
export function reviewMarkdown(subject: string, answers: ReviewAnswer[], o: { org?: string; generatedAt: string }): string {
  const areas = [...new Set(answers.map((x) => x.area))];
  const lines = [`# Security review: ${sanitizeText(subject, 120)}`, "", `Prepared ${o.generatedAt.slice(0, 10)}${o.org ? ` by ${sanitizeText(o.org, 80)}` : ""} with Saktum. Answers marked **evidence** come from the signed check result and the evidence in this folder; answers marked **vendor** are left for the vendor and were not guessed.`, ""];
  for (const area of areas) { lines.push(`## ${area}`, ""); for (const q of answers.filter((x) => x.area === area)) lines.push(`**${q.question}** _(${q.source})_`, "", q.answer, ""); }
  lines.push("## How to check this pack", "", "```", "npx saktum verify saktum-report.json          # the check result is unaltered", "npx saktum verify attestation.json            # the attestation is unaltered", "npx saktum verify review-pack.json            # every file in this folder is listed with its hash", "```", "");
  return lines.join("\n");
}
export interface ReviewPackManifest { reviewPackFormat: "0.1"; subject: string; createdAt: string; files: { name: string; sha256: string }[] }

/* ------------------------------------------------------------------ 3. pilot kit --------------------------------- */

export interface PilotCheck { id: string; ok: boolean; title: string; detail: string }
/** The health of a design-partner pilot, from the team view: what is in place and what is left. */
export function pilotHealth(t: TeamView, o: { now?: Date } = {}): { passed: number; total: number; checks: PilotCheck[] } {
  const now = (o.now ?? new Date()).getTime(), week = 7 * 86_400_000;
  const repos = t.repos;
  const active = repos.filter((r) => r.lastActivity && now - Date.parse(r.lastActivity) < week);
  const checks: PilotCheck[] = [
    { id: "rules", ok: repos.length > 0 && repos.every((r) => r.rules === "ok"), title: "Every pilot repository has rules", detail: `${repos.filter((r) => r.rules === "ok").length} of ${repos.length}` },
    { id: "enforced", ok: repos.length > 0 && repos.every((r) => r.rules === "ok" && r.mode === "enforce" && (r.claudeCode || r.cursor)), title: "Rules are enforced on a coding agent", detail: `${t.totals.reposEnforced} of ${repos.length}` },
    { id: "git", ok: repos.length > 0 && repos.every((r) => r.gitHooks > 0), title: "Git hooks are installed", detail: `${repos.filter((r) => r.gitHooks > 0).length} of ${repos.length}` },
    { id: "org", ok: repos.every((r) => r.orgCompliant !== false), title: "No repository is looser than the organisation", detail: `${repos.filter((r) => r.orgCompliant === false).length} looser` },
    { id: "proof", ok: t.totals.tampered === 0 && repos.some((r) => r.logs > 0), title: "Receipts exist and every log verifies", detail: t.totals.tampered ? `${t.totals.tampered} do not verify` : `${repos.reduce((a, r) => a + r.logs, 0)} log(s)` },
    { id: "weekly", ok: active.length > 0, title: "Agents used it in the last 7 days", detail: `${active.length} of ${repos.length} repositories active` },
    { id: "exposure", ok: t.machines.length > 0, title: "At least one machine's exposure assessed", detail: `${t.machines.length} machine(s)` }
  ];
  return { passed: checks.filter((c) => c.ok).length, total: checks.length, checks };
}

/* ------------------------------------------------------------------ 4. framework mapping (review pack) ------------- */

export interface FrameworkRow { framework: string; ref: string; asks: string; evidence: string; state: "evidence" | "partial" | "vendor" }
/** Where the pack's evidence lines up with NIST AI RMF 1.0, ISO/IEC 42001:2023 (Annex A) and the EU AI Act. Alignment
 *  only: which obligations apply depends on the system and the organisation's role; nothing here is a certification. */
export function frameworkMap(r: Result, x: ReviewInputs = {}): FrameworkRow[] {
  const rows: FrameworkRow[] = []; const add = (framework: string, ref: string, asks: string, evidence: string | undefined, partial = false) =>
    rows.push({ framework, ref, asks, evidence: evidence ?? "Not shown by this pack: for the vendor to answer.", state: evidence ? (partial ? "partial" : "evidence") : "vendor" });
  const sec = r.findings.filter((f) => f.pack === "security" && f.scored && !f.suppressed);
  const secText = sec.length ? `${sec.length} security checks in the signed result, ${sec.filter((f) => f.status === "fail").length} failed (security-packet.html)` : undefined;
  const rec = x.receipts ? `${x.receipts.calls} actions in ${x.receipts.logs} signed, hash-chained receipt log(s), ${x.receipts.verifiedLogs} verifying (evidence/receipts)` : undefined;
  const oversight = x.receipts || x.mandate ? [x.receipts ? `${x.receipts.asked} action(s) sent to a person, ${x.receipts.blocked} blocked` : "", x.mandate?.approveAbove ? `a person approves above ${x.mandate.approveAbove}` : ""].filter(Boolean).join("; ") || undefined : undefined;
  const stop = x.mandate ? `the agent's mandate expires ${x.mandate.expires} and can be revoked${x.mandate.countersigned ? " (countersigned by the operator)" : ""}` : undefined;
  const subject = `the reviewed server and its ${r.target.toolCount ?? 0} tool(s), pinned by fingerprint${r.capabilities ? `; what its tools can do (${r.capabilities.capabilities.length} capabilities)` : ""}`;
  const N = "NIST AI RMF 1.0", I = "ISO/IEC 42001:2023", E = "EU AI Act";
  add(N, "GOVERN 1.6", "An inventory of AI systems", subject, true);
  add(N, "GOVERN 6.1", "Policies for risks from third-party AI components", `a signed check of this third-party component${r.riskTier ? `; risk tier ${r.riskTier.tier}` : ""}`, true);
  add(N, "MAP 4.1", "Risks of components, including third-party software, are mapped", r.capabilities ? `capabilities and their basis${r.capabilities.lethalTrifecta ? "; the untrusted input, private data and exfiltration combination is flagged" : ""}` : undefined, true);
  add(N, "MEASURE 2.7", "Security and resilience are evaluated and documented", secText);
  add(N, "MEASURE 2.8", "Transparency and accountability are examined", rec);
  add(N, "MANAGE 2.4", "Mechanisms to disengage or deactivate the system", stop);
  add(N, "MANAGE 4.1", "Monitoring after deployment", rec ? `${rec}; the attestation lapses after its validity unless re-checked` : "the attestation lapses unless re-checked (attestation.json)", !rec);
  add(I, "A.6.2.6", "AI system operation and monitoring", rec);
  add(I, "A.6.2.8", "Recording of event logs", rec);
  add(I, "A.9.2", "Processes for responsible use", x.mandate ? `a signed mandate: ${x.mandate.tools?.length ? `${x.mandate.tools.length} tool(s)` : "any tool"}, destructive actions ${x.mandate.destructive ? "allowed" : "not allowed"}` : undefined);
  add(I, "A.10.3", "Suppliers of AI components are assessed", `the signed check result and attestation for this supplier's component`, true);
  add(E, "Art. 12", "Automatic recording of events (logs) for high-risk systems", rec);
  add(E, "Art. 14", "Human oversight", oversight);
  add(E, "Art. 15", "Accuracy, robustness and cybersecurity", secText, true);
  add(E, "Art. 26", "Deployers monitor operation and keep the logs", rec, true);
  // AIUC-1 (v0.25): items a coding or tool-using agent is asked to evidence; version-pinned, evidence for, not certification.
  const A = "AIUC-1 (Q4 2026)";
  const integrity = x.receipts ? `Ed25519-signed, hash-chained receipt logs anyone can verify offline: ${x.receipts.verifiedLogs} of ${x.receipts.logs} verify (saktum receipts verify)` : undefined;
  add(A, "D003.1", "Tool authorization and validation", x.mandate ? `a signed mandate naming ${x.mandate.tools?.length ? `${x.mandate.tools.length} allowed tool(s)` : "the agent's tools"}; ${subject}` : `${subject}`, !x.mandate);
  add(A, "D003.3", "Tool call log", rec);
  add(A, "D003.4", "Human-approval workflows", oversight);
  add(A, "E015.1", "Logging implementation", rec);
  add(A, "E015.2", "AI agent logging (provenance)", x.mandate ? `each action signed with the agent's own key, under a mandate signed by its owner${x.mandate.countersigned ? " and countersigned by the operator" : ""}` : rec, !x.mandate);
  add(A, "E015.4", "Log integrity protection", integrity);
  add(A, "A008.5", "Secrets kept out of logs", rec ? "receipts hold a hash of each action's inputs, never the inputs" : undefined);
  add(A, "B006.1", "Agent service access restrictions", `${subject}; calls to tools that change are refused by the proxy when pinned`, true);
  add(A, "E006.1", "Vendor due diligence", `the signed check result, attestation and security packet for this component`, true);
  add(A, "C009.1", "User intervention mechanisms", stop, true);
  // OSFI E-23 (v0.27): model risk management for Canadian federally regulated financial institutions, effective 1 May 2027.
  const O = "OSFI E-23 (Canada, from 1 May 2027)";
  add(O, "Inventory", "A complete model inventory, including third-party AI", subject, true);
  add(O, "Risk rating", "Models rated by risk; controls scaled to the rating", r.riskTier ? `risk tier ${r.riskTier.tier} for this component` : undefined, true);
  add(O, "Independent review", "Review independent of the people who built or bought it", x.assurance ? `assurance ${x.assurance}: who else checked it is in TRUST-PROFILE.md` : undefined, true);
  add(O, "Monitoring", "Ongoing monitoring, with records", rec);
  add(O, "Third parties (B-10)", "Third-party models and vendors are assessed", `the signed check result and attestation for this supplier's component`, true);
  return rows;
}
export function frameworksMarkdown(subject: string, rows: FrameworkRow[], generatedAt: string): string {
  const lines = [`# Framework alignment: ${sanitizeText(subject, 120)}`, "", `Prepared ${generatedAt.slice(0, 10)} with Saktum from the evidence in this folder. **This is alignment, not certification.** AIUC-1 rows show evidence for the named items as published in Q4 2026; certification is done by accredited auditors, and Saktum is not affiliated with AIUC. Which obligations apply depends on the system's risk and your organisation's role (for example provider or deployer under the EU AI Act); check each reference against the official text and with your advisers.`, "",
    "State: **evidence** (shown by this pack), **partial** (supports the requirement, does not meet it alone), **vendor** (not shown; for the vendor to answer).", ""];
  for (const fw of [...new Set(rows.map((r) => r.framework))]) {
    lines.push(`## ${fw}`, "", "| Reference | Asks for | Evidence in this pack | State |", "| --- | --- | --- | --- |");
    for (const r of rows.filter((x) => x.framework === fw)) lines.push(`| ${r.ref} | ${r.asks} | ${r.evidence.replace(/\|/g, "/")} | ${r.state} |`);
    lines.push("");
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ 5. SIEM output -------------------------------- */

export interface SiemEvent { time: string; agent: string; service: string; tool: string; operation: string; outcome: string; status: string; reason: string; rule?: string; flags: string[]; seq: number; entryHash: string; log: string; verified: boolean }
/** One event per receipt, with no argument values (receipts hold only their hash). */
export function siemEvents(entries: ReceiptLogEntry[], o: { log: string; verified: boolean }): SiemEvent[] {
  return entries.map((e) => { const env = e.receipt.envelope; return {
    time: env.timestamp, agent: sanitizeText(String(env.caller?.agent ?? ""), 120), service: sanitizeText(String(env.target?.service ?? ""), 80), tool: sanitizeText(String(env.tool ?? ""), 120),
    operation: sanitizeText(String(env.operation ?? ""), 40), outcome: e.receipt.outcome, status: e.result.status, reason: sanitizeText(String(e.receipt.reason ?? ""), 300),
    ...(e.result.code ? { rule: sanitizeText(e.result.code, 80) } : {}), flags: (e.result.flags ?? []).map((f) => sanitizeText(f, 40)), seq: e.seq, entryHash: e.entryHash, log: sanitizeText(o.log, 200), verified: o.verified }; });
}
const cefHead = (s: string) => s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
const cefVal = (s: string) => s.replace(/\\/g, "\\\\").replace(/=/g, "\\=").replace(/\r?\n/g, "\\n");
export function siemLine(ev: SiemEvent, format: "cef" | "splunk" | "ndjson", version: string): string {
  if (format === "ndjson") return JSON.stringify(ev);
  if (format === "splunk") return JSON.stringify({ time: Date.parse(ev.time) / 1000, source: "saktum", sourcetype: "saktum:receipt", event: ev });
  const flagged = ev.flags.includes("approval-requested") ? "ask" : ev.flags.some((f) => f.startsWith("would-")) ? "would-block" : ev.outcome;
  const sev = !ev.verified ? 10 : flagged === "deny" ? 7 : flagged === "ask" || flagged === "would-block" ? 5 : 1;
  const ext: [string, string][] = [["rt", String(Date.parse(ev.time))], ["act", flagged], ["suser", ev.agent], ["cs1Label", "tool"], ["cs1", ev.tool], ["cs2Label", "service"], ["cs2", ev.service],
    ["cs3Label", "reason"], ["cs3", ev.reason], ["cs4Label", "entryHash"], ["cs4", ev.entryHash], ["cs5Label", "logVerified"], ["cs5", String(ev.verified)], ["cn1Label", "seq"], ["cn1", String(ev.seq)],
    ...(ev.rule ? [["cs6Label", "rule"], ["cs6", ev.rule]] as [string, string][] : [])];
  return `CEF:0|Saktum|Saktum|${cefHead(version)}|${cefHead(`${ev.operation || "action"}-${flagged}`)}|${cefHead(`Agent ${flagged}: ${ev.tool}`.slice(0, 120))}|${sev}|${ext.map(([k, v]) => `${k}=${cefVal(v)}`).join(" ")}`;
}
