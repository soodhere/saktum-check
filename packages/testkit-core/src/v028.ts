// v0.28 (Rebaseline 23.0, final scope 29 Dec 2026): easy to adopt, and able to show who uses it and who would pay.
// Providers' declarations become callers' defaults; rules suggested from what agents did; oversight measured; a weekly
// value report; a model inventory for risk tools; other scanners' results as signed evidence; opt-in check-ins.
// No telemetry: every output stays on the machine unless the person chooses to send it.
import { canonicalize, sha256Tag, signDocument, verifyDocument, type SigningKey } from "@saktum/sign";
import { actionClass } from "./vocab.js";
import type { ReceiptLogEntry } from "./receipts.js";
import type { ExposureReport } from "./exposure.js";
import { sanitizeText } from "./safe.js";
import { textMatch, commandParts } from "./rules.js";

type ToolLike = { name: string; description?: string; inputSchema?: unknown; annotations?: Record<string, unknown>; _meta?: Record<string, unknown> };
const digest = (x: unknown) => sha256Tag(canonicalize(x));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const median = (xs: number[]) => { if (!xs.length) return undefined; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/* ------------------------------------------------------------ 13. declarations become callers' defaults ----------- */

export type DeclaredEffect = "read" | "write" | "irreversible" | "money" | "communicate" | "unknown";
export interface ToolEffect { tool: string; effect: DeclaredEffect; basis: "declared" | "annotations" | "inferred" }

/** What a tool does, from the publisher's declaration (io.saktum/action), else MCP annotations, else its name (inferred). */
export function toolEffect(t: ToolLike): ToolEffect {
  const ac = actionClass(t as never);
  const fromClass = (c: string): DeclaredEffect => c === "pay" || c === "book" ? "money" : c === "cancel" || c === "deploy" ? "irreversible"
    : c === "communicate" ? "communicate" : c === "search" ? "read" : c === "other" ? "unknown" : "write";
  if (ac.basis === "declared") return { tool: t.name, effect: fromClass(ac.cls), basis: "declared" };
  const a = t.annotations ?? {};
  if (a.readOnlyHint === true) return { tool: t.name, effect: "read", basis: "annotations" };
  if (a.destructiveHint === true) return { tool: t.name, effect: "irreversible", basis: "annotations" };
  if (a.readOnlyHint === false || a.destructiveHint === false) return { tool: t.name, effect: "write", basis: "annotations" };
  return { tool: t.name, effect: fromClass(ac.cls), basis: "inferred" };
}

export interface DeclaredServer { server: string; tools: ToolLike[]; source: string }
export interface Defaults { ask: string[]; approvedServers: string[]; undeclared: { server: string; tool: string; guess: DeclaredEffect }[]; lines: (ToolEffect & { server: string; rule: "ask" | "record" })[] }
const mcpName = (server: string, tool: string) => `mcp__${server.replace(/[^A-Za-z0-9_-]/g, "_")}__${tool}`;

/** Callers' default rules from providers' declarations: approval only where a tool is declared to be irreversible, to move
 *  money or to send messages; everything else is recorded. Tools with no declaration are listed, never guessed into rules. */
export function defaultsFromDeclarations(servers: DeclaredServer[]): Defaults {
  const lines: Defaults["lines"] = [], undeclared: Defaults["undeclared"] = [];
  for (const s of servers) for (const t of s.tools) {
    const e = toolEffect(t);
    if (e.basis === "inferred") { undeclared.push({ server: s.server, tool: t.name, guess: e.effect }); lines.push({ ...e, server: s.server, rule: "record" }); continue; }
    lines.push({ ...e, server: s.server, rule: ["irreversible", "money", "communicate"].includes(e.effect) ? "ask" : "record" });
  }
  return { ask: lines.filter((l) => l.rule === "ask").map((l) => mcpName(l.server, l.tool)), approvedServers: [...new Set(servers.map((s) => s.server))].sort(), undeclared, lines };
}

/** Read a declaration file: a tools/list result ({ tools }), an array of tools, or a signed manifest (capabilities with action). */
export function declaredServerFrom(json: unknown, source: string, server?: string): DeclaredServer {
  const j = json as Record<string, unknown>;
  const name = server ?? (j?.server && typeof j.server === "object" ? String((j.server as { name?: string }).name ?? "") : "") ?? "";
  if (j && j.manifestFormat && Array.isArray(j.capabilities)) {
    const tools = (j.capabilities as { tool: string; action?: string }[]).map((c) => ({ name: c.tool, _meta: c.action && c.action !== "other" ? { "io.saktum/action": c.action } : {} }));
    return { server: name || source, tools, source };
  }
  const tools = (Array.isArray(json) ? json : Array.isArray(j?.tools) ? j.tools : []) as ToolLike[];
  if (!tools.length) throw new Error(`${source}: no tools found (expected a tools/list result, an array of tools, or a signed manifest).`);
  return { server: name || source.replace(/^.*[\\/]/, "").replace(/\.(tools\.)?json$/, ""), tools, source };
}

/** The rules file with observe mode and/or the declared defaults applied. */
export function applyDefaultsToRulesYaml(yaml: string, o: { observe?: boolean; defaults?: Defaults }): string {
  let out = yaml;
  if (o.observe) out = out.replace(/^mode: enforce(\s+#.*)?$/m, "mode: observe            # observe records what would have been stopped and blocks nothing; switch to enforce when ready");
  const d = o.defaults;
  if (d?.ask.length) out = out.replace(/(^tools:.*\n  deny: \[\]\n  ask:\n)/m, `$1${d.ask.map((n) => `    - ${JSON.stringify(n)}          # declared by its publisher`).join("\n")}\n`);
  return out;
}

/* ------------------------------------------------------------ 6. rules suggested from observed activity ----------- */

export interface RuleSuggestion { change: "enforce" | "keep-asking" | "record-only" | "deny-unused" | "review"; rule: string; evidence: string; count: number }
export interface RulesSuggestion { rulesSuggestionFormat: "0.1"; createdAt: string; from?: string; to?: string; days: number; actions: number; observeMode: boolean; suggestions: RuleSuggestion[]; summary: string }

const flagsOf = (e: ReceiptLogEntry) => e.result.flags ?? [];
/** From hook receipts (ideally a week in observe mode): which rules would have stopped real work, which ask so often that
 *  people stop reading, and which risky rules nobody needed (deny them). Owners are not asked to write policy. */
export function suggestRules(entries: ReceiptLogEntry[], rules?: { commandsDeny?: string[]; commandsAsk?: string[]; toolsDeny?: string[]; toolsAsk?: string[] }, now = new Date()): RulesSuggestion {
  const pre = entries.filter((e) => e.receipt.envelope.operation !== "PostToolUse");
  const ran = new Set(entries.filter((e) => e.receipt.envelope.operation === "PostToolUse").map((e) => `${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`));
  const byRule = new Map<string, { wouldDeny: number; asks: number; wouldDenyRan: number }>();
  // Attribute each decision to the exact pattern in the rules file: the receipt's reason carries the command or tool.
  const lists: Record<string, string[]> = { "commands.deny": rules?.commandsDeny ?? [], "commands.ask": rules?.commandsAsk ?? [], "tools.deny": rules?.toolsDeny ?? [], "tools.ask": rules?.toolsAsk ?? [] };
  const labelOf = (e: ReceiptLogEntry): string | undefined => {
    const code = e.result.code; if (!code) return undefined;
    const pats = lists[code]; if (!pats?.length) return code;
    const subject = code.startsWith("tools.") ? e.receipt.envelope.tool : (e.receipt.reason ?? "").replace(/^.*?:\s*(?=[^:]*$)/, "").replace(/^.*(before|command): /, "");
    const parts = code.startsWith("tools.") ? [subject] : commandParts(subject);
    const hit = pats.find((p) => !p.startsWith("!") && parts.some((s) => textMatch(p, s)));
    return hit ? `${code} ${hit}` : code;
  };
  for (const e of pre) {
    const code = labelOf(e); if (!code) continue;
    const r = byRule.get(code) ?? { wouldDeny: 0, asks: 0, wouldDenyRan: 0 };
    if (flagsOf(e).includes("would-deny") || e.receipt.outcome === "deny") { r.wouldDeny++; if (ran.has(`${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`)) r.wouldDenyRan++; }
    if (flagsOf(e).includes("approval-requested") || flagsOf(e).includes("would-ask")) r.asks++;
    byRule.set(code, r);
  }
  const times = entries.map((e) => Date.parse(e.receipt.issuedAt)).filter(Number.isFinite);
  const days = times.length ? Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / 86400000)) : 0;
  const observeMode = pre.some((e) => (e.receipt.envelope as { context?: { rules?: string } }).context?.rules === "observe");
  const s: RuleSuggestion[] = [];
  for (const [rule, r] of [...byRule].sort()) {
    if (r.wouldDeny && r.wouldDenyRan === 0) s.push({ change: "enforce", rule, count: r.wouldDeny, evidence: `would have stopped ${r.wouldDeny} action(s); none of them was needed to finish the work` });
    else if (r.wouldDenyRan) s.push({ change: "review", rule, count: r.wouldDenyRan, evidence: `would have stopped ${r.wouldDenyRan} action(s) that the work then needed: make it ask, or narrow it, before enforcing` });
    if (r.asks) {
      const perDay = r.asks / Math.max(1, days);
      s.push(perDay > 10 ? { change: "record-only", rule, count: r.asks, evidence: `asked ${r.asks} time(s) (${perDay.toFixed(1)} a day): at this rate people approve without reading; record it instead, unless it can't be undone` }
        : { change: "keep-asking", rule, count: r.asks, evidence: `asked ${r.asks} time(s): rare enough to be read` });
    }
  }
  const fired = new Set(byRule.keys());
  for (const [list, pats] of [["commands.ask", rules?.commandsAsk ?? []], ["tools.ask", rules?.toolsAsk ?? []]] as const) for (const p of pats) {
    const code = `${list} ${p}`;
    if (!p.startsWith("!") && !fired.has(code) && days >= 7) s.push({ change: "deny-unused", rule: p, count: 0, evidence: `never needed in ${days} days: deny it instead of asking` });
  }
  const summary = `${pre.length} action(s) over ${days} day(s)${observeMode ? " in observe mode" : ""}: ${s.filter((x) => x.change === "enforce").length} rule(s) ready to enforce, ${s.filter((x) => x.change === "review").length} to review, ${s.filter((x) => x.change === "record-only").length} asking too often, ${s.filter((x) => x.change === "deny-unused").length} never needed.`;
  return { rulesSuggestionFormat: "0.1", createdAt: now.toISOString(), from: entries[0]?.receipt.issuedAt, to: entries[entries.length - 1]?.receipt.issuedAt, days, actions: pre.length, observeMode, suggestions: s, summary };
}

/* ------------------------------------------------------------ 5. oversight that is real, not rubber-stamped ------- */

export interface ApprovalEvent { tool: string; requestedAt: string; decidedAt?: string; decision: "approved" | "denied" | "no-answer"; approver?: string; source: string }
export interface ApprovalsReport { approvalsReportFormat: "0.1"; createdAt: string; requests: number; approved: number; denied: number; noAnswer: number; approvalRate?: number;
  medianSecondsToDecide?: number; topApproverShare?: number; approvers: number; repeated: { tool: string; times: number }[]; flags: string[]; healthy: boolean; summary: string }

/** Approval events from hook receipts: an approval request followed by the same action running counts as approved (the
 *  time to decide is an upper bound: it includes the action's own run time); a request that never ran, as not approved. */
export function approvalEventsFromReceipts(entries: ReceiptLogEntry[]): ApprovalEvent[] {
  const posts = entries.filter((e) => e.receipt.envelope.operation === "PostToolUse");
  // In observe mode nobody was asked (the action ran on), so those are not approvals.
  return entries.filter((e) => flagsOf(e).includes("approval-requested") && !flagsOf(e).includes("would-ask")).map((e) => {
    const k = `${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`;
    const p = posts.find((x) => `${x.receipt.envelope.tool}|${x.receipt.envelope.argumentsHash}` === k && x.receipt.issuedAt >= e.receipt.issuedAt);
    return { tool: e.receipt.envelope.tool, requestedAt: e.receipt.issuedAt, ...(p ? { decidedAt: p.receipt.issuedAt } : {}), decision: p ? "approved" : "no-answer", source: "receipts" } as ApprovalEvent;
  });
}
/** Approval events from the approvals file (signed approvals of exactly one action). */
export function approvalEventsFromFile(a: { approvals?: Record<string, unknown>[]; pending?: { id: string; tool: string; at: string }[]; used?: string[] }): ApprovalEvent[] {
  return (a.pending ?? []).map((p) => {
    const ap = (a.approvals ?? []).find((x) => x.approval === p.id) as { approvedBy?: string; approvedAt?: string } | undefined;
    return { tool: p.tool, requestedAt: p.at, ...(ap?.approvedAt ? { decidedAt: ap.approvedAt } : {}), decision: ap ? "approved" : "no-answer", ...(ap?.approvedBy ? { approver: ap.approvedBy } : {}), source: "approvals" } as ApprovalEvent;
  });
}
/** Is oversight real? Flags rubber-stamping: at least 20 requests, over 95% approved, decided in under 5 seconds (median),
 *  or one person approving over 90%. Repeated approvals of the same tool are candidates for a rule. */
export function approvalsReport(events: ApprovalEvent[], now = new Date()): ApprovalsReport {
  const approved = events.filter((e) => e.decision === "approved"), denied = events.filter((e) => e.decision === "denied").length, noAnswer = events.filter((e) => e.decision === "no-answer").length;
  const decided = approved.length + denied;
  const secs = events.filter((e) => e.decidedAt).map((e) => (Date.parse(e.decidedAt!) - Date.parse(e.requestedAt)) / 1000).filter((x) => x >= 0);
  const by = new Map<string, number>(); for (const e of approved) if (e.approver) by.set(e.approver, (by.get(e.approver) ?? 0) + 1);
  const top = Math.max(0, ...by.values()); const withApprover = [...by.values()].reduce((a, b) => a + b, 0);
  const rep = new Map<string, number>(); for (const e of approved) rep.set(e.tool, (rep.get(e.tool) ?? 0) + 1);
  const rate = decided ? approved.length / decided : undefined, med = median(secs), share = withApprover ? top / withApprover : undefined;
  const flags: string[] = [];
  if (events.length >= 20 && rate !== undefined && rate > 0.95 && med !== undefined && med < 5) flags.push("rubber-stamping: over 95% approved, in under 5 seconds (median)");
  else if (events.length >= 20 && rate !== undefined && rate > 0.98) flags.push("almost everything approved: check that people read what they approve");
  if (withApprover >= 10 && share !== undefined && share > 0.9 && by.size >= 1) flags.push("one person approves over 90%: spread the load or add a second approver for what can't be undone");
  if (events.length >= 20 && events.length / Math.max(1, new Set(events.map((e) => e.requestedAt.slice(0, 10))).size) > 30) flags.push("over 30 requests a day: too many to read; move the frequent ones to rules");
  const repeated = [...rep].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).map(([tool, times]) => ({ tool, times }));
  const healthy = flags.length === 0;
  const summary = events.length ? `${events.length} approval request(s): ${approved.length} approved, ${denied} refused, ${noAnswer} not answered${rate !== undefined ? ` (${Math.round(rate * 100)}% approved)` : ""}${med !== undefined ? `, median ${med < 60 ? `${Math.round(med)} s` : `${Math.round(med / 60)} min`} to decide` : ""}. ${healthy ? "No signs of rubber-stamping." : flags.join("; ") + "."}`
    : "No approval requests in this period.";
  return { approvalsReportFormat: "0.1", createdAt: now.toISOString(), requests: events.length, approved: approved.length, denied, noAnswer, ...(rate !== undefined ? { approvalRate: Number(rate.toFixed(3)) } : {}),
    ...(med !== undefined ? { medianSecondsToDecide: Number(med.toFixed(1)) } : {}), ...(share !== undefined ? { topApproverShare: Number(share.toFixed(3)) } : {}), approvers: by.size, repeated, flags, healthy, summary };
}

/* ------------------------------------------------------------ 17. the weekly value report ------------------------- */

export interface ValueReport { valueReportFormat: "0.1"; createdAt: string; from?: string; to?: string; actions: number; ran: number; stopped: number; wouldStop: number; heldForApproval: number;
  agents: number; tools: { tool: string; count: number }[]; toolsChecked: { server: string; grade?: string; score?: number }[]; oversight?: { healthy: boolean; summary: string }; receiptsVerified: boolean; headline: string; shareText: string }

/** One page a person forwards to their manager: what agents did, what was stopped or held, which tools were checked, and
 *  whether oversight is real. Counts only; made on the person's own machine. */
export function valueReport(entries: ReceiptLogEntry[], o: { checks?: { server: string; grade?: string; score?: number }[]; oversight?: ApprovalsReport; verified: boolean; now?: Date }): ValueReport {
  const pre = entries.filter((e) => e.receipt.envelope.operation !== "PostToolUse");
  const ran = entries.filter((e) => e.receipt.envelope.operation === "PostToolUse" || (e.receipt.envelope.operation !== "PreToolUse" && e.receipt.outcome !== "deny")).length;
  const stopped = pre.filter((e) => e.receipt.outcome === "deny").length, wouldStop = pre.filter((e) => flagsOf(e).includes("would-deny")).length;
  const held = pre.filter((e) => flagsOf(e).includes("approval-requested") && !flagsOf(e).includes("would-ask")).length;
  const wouldAsk = pre.filter((e) => flagsOf(e).includes("would-ask")).length;
  const by = new Map<string, number>(); for (const e of pre) by.set(e.receipt.envelope.tool, (by.get(e.receipt.envelope.tool) ?? 0) + 1);
  const agents = new Set(pre.map((e) => e.receipt.envelope.caller.agent ?? "unidentified")).size;
  const headline = `${pre.length} agent action(s) recorded: ${stopped} stopped, ${held} held for a person${wouldStop || wouldAsk ? `; in observe mode, rules would have stopped ${wouldStop} and asked about ${wouldAsk}` : ""}.`;
  const shareText = `This week our AI agents took ${pre.length} actions under one set of rules: ${stopped} risky ones were stopped and ${held} waited for a person. Every action has a signed receipt anyone can verify.`;
  return { valueReportFormat: "0.1", createdAt: (o.now ?? new Date()).toISOString(), from: entries[0]?.receipt.issuedAt, to: entries[entries.length - 1]?.receipt.issuedAt, actions: pre.length, ran, stopped, wouldStop, heldForApproval: held, agents,
    tools: [...by].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tool, count]) => ({ tool: sanitizeText(tool, 80), count })), toolsChecked: (o.checks ?? []).map((c) => ({ server: sanitizeText(c.server, 80), ...(c.grade ? { grade: c.grade } : {}), ...(c.score !== undefined ? { score: c.score } : {}) })),
    ...(o.oversight ? { oversight: { healthy: o.oversight.healthy, summary: o.oversight.summary } } : {}), receiptsVerified: o.verified, headline, shareText };
}
export function valueReportHtml(r: ValueReport): string {
  const tile = (n: number, l: string) => `<div class="t"><b>${n}</b><span>${esc(l)}</span></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Agents this week</title><style>
body{font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:#1b1b2b;max-width:760px;margin:30px auto;padding:0 18px}h1{margin:0 0 4px}.m{color:#55556a;font-size:14px}
.ts{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:20px 0}.t{border:1px solid #e3e2ec;border-radius:12px;padding:12px}.t b{display:block;font-size:26px}.t span{font-size:13px;color:#55556a}
table{width:100%;border-collapse:collapse;margin:8px 0 18px}td,th{text-align:left;padding:7px 6px;border-top:1px solid #e3e2ec;font-size:14.5px}.ok{color:#1c7a45}.warn{color:#a8501a}@media(max-width:600px){.ts{grid-template-columns:1fr 1fr}}</style></head><body>
<h1>Our AI agents this week</h1><p class="m">${esc((r.from ?? "").slice(0, 10))} to ${esc((r.to ?? "").slice(0, 10))} · made by Saktum on this machine, counts only · receipts ${r.receiptsVerified ? "signed and verified" : "NOT verified"}</p>
<p><b>${esc(r.headline)}</b></p><div class="ts">${tile(r.actions, "actions recorded")}${tile(r.stopped, "stopped before they ran")}${tile(r.heldForApproval, "held for a person")}${tile(r.agents, "agents")}</div>
${r.oversight ? `<h2>Is oversight real?</h2><p class="${r.oversight.healthy ? "ok" : "warn"}">${esc(r.oversight.summary)}</p>` : ""}
${r.tools.length ? `<h2>What agents used most</h2><table><tr><th>Tool</th><th>Actions</th></tr>${r.tools.map((t) => `<tr><td>${esc(t.tool)}</td><td>${t.count}</td></tr>`).join("")}</table>` : ""}
${r.toolsChecked.length ? `<h2>Tools checked</h2><table><tr><th>Server</th><th>Grade</th></tr>${r.toolsChecked.map((t) => `<tr><td>${esc(t.server)}</td><td>${esc(t.grade ?? "")}${t.score !== undefined ? ` (${t.score})` : ""}</td></tr>`).join("")}</table>` : ""}
<p class="m">Anyone can verify the receipts behind these numbers: <code>npx saktum receipts verify</code>.</p></body></html>\n`;
}

/* ------------------------------------------------------------ 1. model inventory for risk tools ------------------- */

export interface InventoryRow { kind: "agent-client" | "tool-server"; name: string; client: string; owner: string; purpose: string; riskTier: string; reaches: string;
  supplier: string; launch: string; pinned: string; governed: string; assurance: string; lastIndependentReview: string; monitoredSince: string; declarations: string }
export interface Inventory { inventoryFormat: "0.1"; createdAt: string; machine: string; rows: InventoryRow[] }
export const INVENTORY_COLUMNS: (keyof InventoryRow)[] = ["kind", "name", "client", "owner", "purpose", "riskTier", "reaches", "supplier", "launch", "pinned", "governed", "assurance", "lastIndependentReview", "monitoredSince", "declarations"];
// Exposure capability names: runs commands, files, private data, untrusted content, sends out, money.
const tierOf = (caps: string[]) => caps.some((c) => /runs commands|money|shell|exec|payment|deploy/i.test(c)) ? "R3 high" : caps.some((c) => /private data|sends out|files|write|send|delete|database/i.test(c)) ? "R2 medium" : caps.length ? "R1 low" : "R0 unknown";

/** One row per agent client and per tool server it can reach, with the columns a model inventory asks for (owner,
 *  purpose, risk tier, what it reaches, supplier, last independent review, monitoring). Blank cells are for the owner. */
export function buildInventory(x: ExposureReport, o: { owner?: string; assurance?: Record<string, { level: string; at?: string }>; monitored?: Record<string, string>; declared?: Record<string, number>; now?: Date } = {}): Inventory {
  const rows: InventoryRow[] = [];
  for (const c of x.clients) rows.push({ kind: "agent-client", name: c, client: c, owner: o.owner ?? "", purpose: "", riskTier: tierOf(x.servers.filter((s) => s.client === c).flatMap((s) => s.capabilities)),
    reaches: `${x.servers.filter((s) => s.client === c).length} tool server(s)`, supplier: c.split(" ")[0] ?? "", launch: "", pinned: "", governed: x.servers.filter((s) => s.client === c).every((s) => s.governed) ? "yes" : "partly", assurance: "", lastIndependentReview: "", monitoredSince: o.monitored?.[c] ?? "", declarations: "" });
  for (const s of x.servers) {
    const a = o.assurance?.[s.name];
    rows.push({ kind: "tool-server", name: sanitizeText(s.name, 80), client: s.client, owner: o.owner ?? "", purpose: "", riskTier: tierOf(s.capabilities), reaches: s.capabilities.join("; "),
      supplier: sanitizeText(s.package ?? (s.launch === "remote" ? s.target : ""), 120), launch: s.launch, pinned: s.pinned === null ? "" : s.pinned ? "yes" : "no", governed: s.governed ? "yes" : "no",
      assurance: a?.level ?? "", lastIndependentReview: a?.at ?? "", monitoredSince: o.monitored?.[s.name] ?? "", declarations: o.declared?.[s.name] !== undefined ? `${o.declared[s.name]} tool(s) declared` : "" });
  }
  return { inventoryFormat: "0.1", createdAt: (o.now ?? new Date()).toISOString(), machine: sanitizeText(x.machine, 60), rows };
}
export function inventoryCsv(inv: Inventory): string {
  const cell = (v: string) => { const s = String(v ?? ""); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  return [INVENTORY_COLUMNS.join(","), ...inv.rows.map((r) => INVENTORY_COLUMNS.map((k) => cell(r[k])).join(","))].join("\n") + "\n";
}

/* ------------------------------------------------------------ 3. other scanners' results as signed evidence ------- */

export interface ImportedFinding { ruleId: string; level: string; message: string; location?: string }
export interface ScannerImport { scannerImportFormat: "0.1"; id: string; createdAt: string; scanner: { name: string; version?: string }; target: { server: string; toolsFingerprint?: string };
  importedBy: string; sarifDigest: string; findings: ImportedFinding[]; counts: Record<string, number>; affectsGrade: false; note: string }

/** Findings from any scanner that writes SARIF, as a signed, labelled piece of evidence. Never changes the grade. */
export function importSarif(sarif: unknown, o: { server: string; toolsFingerprint?: string; now?: Date }, key: SigningKey): ScannerImport {
  const s = sarif as { runs?: { tool?: { driver?: { name?: string; version?: string; semanticVersion?: string } }; results?: { ruleId?: string; level?: string; message?: { text?: string }; locations?: { physicalLocation?: { artifactLocation?: { uri?: string } } }[] }[] }[] };
  if (!s || !Array.isArray(s.runs) || !s.runs.length) throw new Error("Not a SARIF file: no runs.");
  const run = s.runs[0]!, drv = run.tool?.driver ?? {};
  const findings = s.runs.flatMap((r) => (r.results ?? []).map((x) => ({ ruleId: sanitizeText(x.ruleId ?? "unknown", 120), level: x.level ?? "warning", message: sanitizeText(x.message?.text ?? "", 400),
    ...(x.locations?.[0]?.physicalLocation?.artifactLocation?.uri ? { location: sanitizeText(x.locations[0]!.physicalLocation!.artifactLocation!.uri!, 200) } : {}) })));
  const counts = findings.reduce<Record<string, number>>((m, f) => ({ ...m, [f.level]: (m[f.level] ?? 0) + 1 }), {});
  const body = { scannerImportFormat: "0.1" as const, id: `imp_${digest({ sarif, server: o.server }).slice(7, 23)}`, createdAt: (o.now ?? new Date()).toISOString(),
    scanner: { name: sanitizeText(drv.name ?? "unknown scanner", 80), ...(drv.semanticVersion || drv.version ? { version: sanitizeText(String(drv.semanticVersion ?? drv.version), 40) } : {}) },
    target: { server: sanitizeText(o.server, 120), ...(o.toolsFingerprint ? { toolsFingerprint: o.toolsFingerprint } : {}) }, importedBy: key.kid, sarifDigest: digest(sarif), findings, counts, affectsGrade: false as const,
    note: "Imported evidence from another scanner: shown with its source, never part of the Saktum grade." };
  return signDocument(body, key) as ScannerImport;
}
export function verifyImport(x: ScannerImport): { valid: boolean; kid?: string } { const v = verifyDocument(x as never); return { valid: v.valid && x.affectsGrade === false, kid: v.kid }; }
/** Do two runs of the same scanner agree? (Reproducing an imported result.) */
export function compareImports(a: ScannerImport, b: ScannerImport): { verdict: "reproduced" | "differs"; same: number; onlyFirst: string[]; onlySecond: string[] } {
  const key = (f: ImportedFinding) => `${f.ruleId}|${f.location ?? ""}`;
  const A = new Set(a.findings.map(key)), B = new Set(b.findings.map(key));
  const onlyFirst = [...A].filter((k) => !B.has(k)), onlySecond = [...B].filter((k) => !A.has(k));
  return { verdict: onlyFirst.length || onlySecond.length ? "differs" : "reproduced", same: [...A].filter((k) => B.has(k)).length, onlyFirst, onlySecond };
}

/* ------------------------------------------------------------ 15. opt-in check-in --------------------------------- */

export interface CheckIn { saktumCheckIn: "0.1"; version: string; side: "provider" | "caller"; step: number; daysActive: number; receiptsThisWeek: number; rulesMode?: "enforce" | "observe" | "none" }
/** Counts only: no names, paths, code or machine. The person reviews the prefilled issue and sends it or not. */
export function checkIn(o: Omit<CheckIn, "saktumCheckIn">): CheckIn {
  return { saktumCheckIn: "0.1", version: o.version, side: o.side, step: Math.max(0, Math.min(3, Math.round(o.step))), daysActive: Math.max(0, Math.round(o.daysActive)), receiptsThisWeek: Math.max(0, Math.round(o.receiptsThisWeek)), ...(o.rulesMode ? { rulesMode: o.rulesMode } : {}) };
}
export function checkInUrl(c: CheckIn, repo = "soodhere/saktum-index"): string {
  const body = ["An anonymous check-in from `saktum` (counts only: no names, paths, code or machines). It helps show, in public, whether people keep using Saktum.", "", "```json", JSON.stringify(c, null, 1), "```", "", "Your GitHub username shows on the issue; the open numbers page counts only the totals."].join("\n");
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent("Check-in")}&labels=check-in&body=${encodeURIComponent(body)}`;
}

/* ------------------------------------------------------------ 16. feedback and stop reasons ------------------------ */

export function feedbackUrl(o: { version: string; os: string; command?: string; stopped?: string; text?: string }, repo = "soodhere/saktum-check"): string {
  const title = o.stopped ? `Stopped using: ${sanitizeText(o.stopped, 60)}` : "Feedback";
  const body = [o.stopped ? `**Why I stopped:** ${sanitizeText(o.stopped, 500)}` : sanitizeText(o.text ?? "", 2000) || "_What worked, what didn't, what you expected:_", "", `saktum ${sanitizeText(o.version, 20)} · ${sanitizeText(o.os, 30)}${o.command ? ` · last command: ${sanitizeText(o.command, 40)}` : ""}`].join("\n");
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&labels=${encodeURIComponent(o.stopped ? "stop-reason" : "feedback")}&body=${encodeURIComponent(body)}`;
}

/* ------------------------------------------------------------ 12. publish: the prefilled index submission --------- */

/** The prefilled "Attest:" issue the public index's ledger bot verifies and records (the same format as attest --publish). */
export function publishUrl(o: { server: string; attestation: unknown; ownership: string }, repo = "soodhere/saktum-index"): string {
  const body = [`Publishing a signed Saktum attestation to the public trust ledger. The bot verifies the signature and appends it.`, "", `Ownership: ${sanitizeText(o.ownership, 200)}`, "", "```json", JSON.stringify(o.attestation), "```", ""].join("\n");
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(`Attest: ${sanitizeText(o.server, 80)}`)}&body=${encodeURIComponent(body)}`;
}
export const badgeMarkdown = (server: string, grade: string) => `[![Saktum ${grade}](https://img.shields.io/badge/Saktum-${encodeURIComponent(grade)}-5a3fc0)](https://soodhere.github.io/saktum-index/passports/)`;

/* ------------------------------------------------------------ 9. the agent's stated reason (opt-in) --------------- */

export const REASON_FIELD = "saktum_reason";
/** Adds an optional reason field to each tool's input schema (opt-in at the gateway). */
export function withReasonField<T extends ToolLike>(tools: T[]): T[] {
  return tools.map((t) => {
    const s = (t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object", properties: {} }) as { properties?: Record<string, unknown> };
    if (s.properties && REASON_FIELD in s.properties) return t;
    return { ...t, inputSchema: { ...s, properties: { ...(s.properties ?? {}), [REASON_FIELD]: { type: "string", maxLength: 200, description: "Optional: in a few words, why you are calling this tool. Recorded in the signed receipt; never passed to the tool." } } } };
  });
}
/** Removes the reason before the tool runs; returns it (cut to 200 characters) for the receipt. */
export function takeReason(args: Record<string, unknown> | undefined): { args: Record<string, unknown>; reason?: string } {
  if (!args || !(REASON_FIELD in args)) return { args: args ?? {} };
  const { [REASON_FIELD]: r, ...rest } = args;
  return { args: rest, ...(typeof r === "string" && r.trim() ? { reason: sanitizeText(r, 200) } : {}) };
}

/* ------------------------------------------------------------ 4. a starter check pack ------------------------------ */

export function starterPack(id: string, title = "Our own checks"): { yaml: string; test: string } {
  const safe = id.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "") || "our-checks";
  return { yaml: `packFormat: "0.1"
id: ${safe}
version: 0.1.0
category: security
description: ${title}. Run with saktum check --packs <folder> -- <server>; reruns use the same name, version and digest.
checks:
  - id: ${safe.replace(/[^a-z]/g, "") || "own"}.descriptions.present
    title: Every tool has a usable description
    severity: medium
    safety: passive
    steps: [{ action: analyse, analyser: short-descriptions }]
    fix: Describe what each tool does in a full sentence, so agents and reviewers can tell tools apart.
    references: ["${title}"]
`, test: `# How to test this pack
# 1. Run it:          npx saktum check --packs ./${safe} -- <command that starts your server>
# 2. Its digest:      npx saktum packs digest ./${safe}
# 3. Add checks: copy the check above and pick another analyser (see docs/CHECKS.md for the list), or use
#    "action: call" steps for behaviour (only against servers you own; see docs/WRITING-PACKS.md).
` };
}
export function packDigest(files: { name: string; text: string }[]): string { return digest([...files].sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ name: f.name, sha256: sha256Tag(f.text) }))); }
