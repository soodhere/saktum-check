// v0.23: the first team features, and the evidence a demo needs to be seen, not read.
//  1. Models and cost, observed: Claude Code writes each session's messages (model and exact token use) to a local
//     transcript and passes its path to hooks. Saktum reads it locally: the model behind each action goes into the
//     receipt, a model that is not approved asks or is refused, and per-session token use is signed as a Usage receipt.
//     Cost in dollars only when the repository or organisation gives prices; Saktum never invents a price.
//  2. Signed approvals for a model change, and signed blocks of an agent in a repository.
//  3. The agent registry: one row per agent (coding agents per repository, mandated agents, MCP clients on a machine)
//     with owner, identity (verified, self-registered or local), permissions, models, last seen, actions, cost and risk.
//  4. The team view: repositories, machines and agents in one place, with one story line.
//  5. saktum check --skill: grade an agent skill folder (hidden instructions, risky scripts, secrets, look-alike
//     package installs, what it can reach).
// Pure functions over text and parsed files; the CLI handles reading folders, hooks and output.
import { signDocument, verifyDocument, type SigningKey } from "@saktum/sign";
import { findSecret } from "./guards.js";
import { HIDDEN_INSTRUCTION } from "./patterns.js";
import { sanitizeText } from "./safe.js";
import { textMatch, type ModelPrice, type RepoRules, type HookDecision } from "./rules.js";
import { packageInstalls, packageLookalike } from "./packages-check.js";
import type { ReceiptLogEntry } from "./receipts.js";

/* ------------------------------------------------------------------ 1. models and usage from a transcript -------- */

export interface TokenUsage { input: number; output: number; cacheRead: number; cacheWrite: number; messages: number }
export interface SessionUsage { byModel: Record<string, TokenUsage>; models: string[]; lastModel?: string; messages: number }
const zero = (): TokenUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0 });
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$/;
export const cleanModel = (m: unknown): string | undefined => (typeof m === "string" && MODEL.test(m) && m !== "<synthetic>" ? m : undefined);

/** Token use per model from a Claude Code transcript (JSON lines). A message is counted once, by its id. */
export function transcriptUsage(text: string): SessionUsage {
  const seen = new Map<string, { model: string; u: TokenUsage }>(); let anon = 0;
  const order: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
    let j: { type?: string; message?: { id?: string; model?: unknown; usage?: Record<string, unknown> } };
    try { j = JSON.parse(line); } catch { continue; }
    if (j.type !== "assistant" || !j.message?.usage) continue;
    const model = cleanModel(j.message.model); if (!model) continue;
    const u = j.message.usage;
    const row = { input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens), cacheWrite: n(u.cache_creation_input_tokens), messages: 1 };
    const id = typeof j.message.id === "string" ? j.message.id : `anon-${anon++}`;
    const prev = seen.get(id);
    // The same message is written once per content block; the usage is the same or grows, so keep the largest.
    if (!prev) { seen.set(id, { model, u: row }); order.push(model); }
    else if (row.output >= prev.u.output) seen.set(id, { model, u: row });
  }
  const byModel: Record<string, TokenUsage> = {};
  for (const { model, u } of seen.values()) { const t = (byModel[model] ??= zero()); t.input += u.input; t.output += u.output; t.cacheRead += u.cacheRead; t.cacheWrite += u.cacheWrite; t.messages += 1; }
  return { byModel, models: [...new Set(order)], ...(order.length ? { lastModel: order[order.length - 1] } : {}), messages: seen.size };
}
/** The model of the latest assistant message in the end of a transcript (read only the tail; it can be large). */
export function lastModelOf(tail: string): string | undefined {
  const lines = tail.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]!; if (!l.includes('"assistant"') || !l.includes('"model"')) continue;
    try { const j = JSON.parse(l) as { type?: string; message?: { model?: unknown } }; if (j.type === "assistant") { const m = cleanModel(j.message?.model); if (m) return m; } } catch { /* a cut first line */ }
  }
  return undefined;
}
export const totalTokens = (u: TokenUsage) => u.input + u.output + u.cacheRead + u.cacheWrite;
export function addUsage(a: Record<string, TokenUsage>, b: Record<string, TokenUsage>): Record<string, TokenUsage> {
  const out: Record<string, TokenUsage> = {};
  for (const src of [a, b]) for (const [m, u] of Object.entries(src)) { const t = (out[m] ??= zero()); t.input += u.input; t.output += u.output; t.cacheRead += u.cacheRead; t.cacheWrite += u.cacheWrite; t.messages += u.messages; }
  return out;
}

/* ------------------------------------------------------------------ cost (only with prices someone gave) ---------- */

export function priceFor(model: string, prices: Record<string, ModelPrice>): ModelPrice | undefined {
  if (prices[model]) return prices[model];
  // The most specific pattern wins (longest), so "claude-sonnet-4*" beats "claude-*".
  const hit = Object.keys(prices).filter((p) => textMatch(p, model)).sort((a, b) => b.length - a.length)[0];
  return hit ? prices[hit] : undefined;
}
/** Dollars for the usage, or undefined when any model used has no price (a partial total would mislead). */
export function costOf(byModel: Record<string, TokenUsage>, prices: Record<string, ModelPrice>): number | undefined {
  let usd = 0; const models = Object.keys(byModel); if (!models.length) return 0;
  for (const m of models) {
    const p = priceFor(m, prices); if (!p) return undefined; const u = byModel[m]!;
    usd += (u.input * p.input + u.output * p.output + u.cacheRead * (p.cacheRead ?? p.input) + u.cacheWrite * (p.cacheWrite ?? p.input)) / 1_000_000;
  }
  return Math.round(usd * 10_000) / 10_000;
}
export const fmtTokens = (t: number) => (t >= 1_000_000 ? `${(t / 1_000_000).toFixed(1)}M` : t >= 1_000 ? `${(t / 1_000).toFixed(1)}k` : String(t));
export const fmtUsd = (v: number) => (v >= 100 ? `$${v.toFixed(0)}` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toFixed(3)}`);

/* ------------------------------------------------------------------ 2. signed model approvals --------------------- */

export interface ModelApproval { saktumModelApproval: "0.1"; model: string; subject: string; approvedBy: string; reason?: string; at: string; signature?: unknown }
/** subject: "repository" for coding agents in a repository, or "mandate:<digest>" for one mandated agent. */
export function signModelApproval(o: { model: string; subject?: string; approvedBy: string; reason?: string }, key: SigningKey, now = new Date()): ModelApproval {
  const model = cleanModel(o.model); if (!model && !/^re:/.test(o.model) && !/\*/.test(o.model)) throw new Error("model must look like a model name or pattern (for example claude-sonnet-4-5 or claude-sonnet-*)");
  return signDocument({ saktumModelApproval: "0.1" as const, model: sanitizeText(o.model, 100), subject: sanitizeText(o.subject ?? "repository", 120), approvedBy: sanitizeText(o.approvedBy, 80),
    ...(o.reason ? { reason: sanitizeText(o.reason, 200) } : {}), at: now.toISOString() }, key) as ModelApproval;
}
/** Approvals whose signatures verify (others are ignored and reported). */
export function validApprovals(list: unknown): { valid: (ModelApproval & { kid: string })[]; invalid: number } {
  const arr = Array.isArray(list) ? list : []; const valid: (ModelApproval & { kid: string })[] = []; let invalid = 0;
  for (const a of arr) { const v = a && typeof a === "object" && (a as ModelApproval).saktumModelApproval === "0.1" ? verifyDocument(a as never) : { valid: false };
    if (v.valid) valid.push({ ...(a as ModelApproval), kid: (v as { kid?: string }).kid ?? "" }); else invalid++; }
  return { valid, invalid };
}
/** Whether coding agents may use this model in the repository: the rules' approved list, or a signed approval. */
export function modelDecision(model: string | undefined, rules: Pick<RepoRules, "models">, approvals: ModelApproval[] = [], subject = "repository"): HookDecision & { approvedBy?: string } {
  const m = rules.models; if (!m || !m.approved.length || m.unapproved === "off") return { decision: "none", reason: "no model rule" };
  if (!model) return { decision: "none", reason: "the model could not be read from the session" };
  if (m.approved.some((p) => p.toLowerCase() === model.toLowerCase() || textMatch(p, model))) return { decision: "none", reason: `${model} is approved` };
  const a = approvals.find((x) => x.subject === subject && (x.model.toLowerCase() === model.toLowerCase() || textMatch(x.model, model)));
  if (a) return { decision: "none", reason: `${model} approved by ${a.approvedBy} on ${a.at.slice(0, 10)}`, approvedBy: a.approvedBy };
  return { decision: m.unapproved, reason: `this session uses the model ${model}, which is not approved for this repository (approve it with: saktum model approve ${model} --by <your name>)`, rule: "models.approved" };
}

/* ------------------------------------------------------------------ signed agent blocks --------------------------- */

export interface AgentBlock { saktumAgentBlock: "0.1"; agent: string; by: string; reason?: string; at: string; signature?: unknown }
export const CODING_AGENTS = ["claude-code", "cursor", "generic", "git"] as const;
export function signAgentBlock(o: { agent: string; by: string; reason?: string }, key: SigningKey, now = new Date()): AgentBlock {
  const agent = sanitizeText(o.agent, 120); if (!agent) throw new Error("agent is required");
  return signDocument({ saktumAgentBlock: "0.1" as const, agent, by: sanitizeText(o.by, 80), ...(o.reason ? { reason: sanitizeText(o.reason, 200) } : {}), at: now.toISOString() }, key) as AgentBlock;
}
/** Every block entry is honoured, signed or not: a block only tightens, and removing one is done by unblocking. */
export function blockFor(agent: string, blocks: unknown): AgentBlock | undefined {
  const arr = Array.isArray(blocks) ? (blocks as AgentBlock[]) : [];
  return arr.find((b) => b && typeof b.agent === "string" && (b.agent === agent || b.agent === "*"));
}
export function blockDecision(agent: string, blocks: unknown): HookDecision {
  const b = blockFor(agent, blocks);
  return b ? { decision: "deny", reason: `this agent (${agent}) is blocked in this repository by ${sanitizeText(b.by, 80)} on ${String(b.at).slice(0, 10)}${b.reason ? `: ${sanitizeText(b.reason, 160)}` : ""} (unblock with: saktum agents unblock ${agent})`, rule: "agents.blocked" } : { decision: "none", reason: "not blocked" };
}

/* ------------------------------------------------------------------ 3. the agent registry --------------------------- */

export type Identity = "verified" | "self-registered" | "local";
export interface AgentRow {
  id: string; name: string; kind: "coding-agent" | "mandated-agent" | "mcp-client";
  owner?: string; identity: Identity; identityNote: string; where: string[];
  permissions: string; models: string[]; modelChanges: number; lastSeen?: string;
  actions: number; allowed: number; blocked: number; asked: number;
  tokens: number; usage: Record<string, TokenUsage>; costUsd?: number;
  risk: "high" | "medium" | "low"; riskNote: string; status: "active" | "blocked" | "revoked" | "expired"; statusNote?: string;
  logs: number; verified: boolean;
}
export interface RegistryLog { path: string; repo?: string; entries: ReceiptLogEntry[]; verifiedOk: boolean }
export interface RegistryMandate { file: string; agentId: string; name: string; owner?: string; servers?: string[]; tools?: string[]; destructive: boolean; expires: string; model?: string;
  countersigned: { present: boolean; valid?: boolean; name?: string }; revoked?: boolean }
export interface RegistryClient { client: string; machine: string; servers: number; governed: number; exposedParts: number; parts: number; headline: string }
const ACTION_OPS = (op: string) => op !== "PostToolUse" && op !== "Usage";
export const isAction = (e: ReceiptLogEntry) => ACTION_OPS(e.receipt.envelope.operation);

export function buildRegistry(o: { logs: RegistryLog[]; mandates?: RegistryMandate[]; clients?: RegistryClient[]; blocks?: Record<string, AgentBlock[]>; prices?: Record<string, ModelPrice>; now?: Date }): AgentRow[] {
  type Row = AgentRow & { _models: { at: string; model: string }[]; _sessions: Set<string>; _usage: Record<string, Record<string, TokenUsage>> };
  const rows = new Map<string, Row>();
  const now = o.now ?? new Date(); const prices = o.prices ?? {};
  const get = (id: string, init: () => AgentRow) => { let r = rows.get(id); if (!r) { r = { ...init(), _models: [], _sessions: new Set(), _usage: {} }; rows.set(id, r); } return r; };
  const mandatesById = new Map((o.mandates ?? []).map((m) => [m.agentId, m]));
  for (const m of o.mandates ?? []) {
    const exp = m.expires < now.toISOString().slice(0, 10);
    get(`mandate:${m.agentId}`, () => ({ id: `mandate:${m.agentId}`, name: m.name, kind: "mandated-agent", ...(m.owner ? { owner: m.owner } : {}),
      identity: m.countersigned.present && m.countersigned.valid ? "verified" : "self-registered",
      identityNote: m.countersigned.present && m.countersigned.valid ? `mandate countersigned by ${m.countersigned.name ?? "the operator"}` : m.countersigned.present ? "operator countersignature does not verify" : "signed by its owner only; no operator countersignature",
      where: [], permissions: [m.servers?.length ? `servers: ${m.servers.join(", ")}` : "any server", m.tools?.length ? `tools: ${m.tools.slice(0, 6).join(", ")}${m.tools.length > 6 ? "…" : ""}` : "", m.destructive ? "destructive allowed" : "no destructive"].filter(Boolean).join("; "),
      models: m.model ? [m.model] : [], modelChanges: 0, actions: 0, allowed: 0, blocked: 0, asked: 0, tokens: 0, usage: {}, risk: "low", riskNote: "", logs: 0, verified: true,
      status: m.revoked ? "revoked" : exp ? "expired" : "active", ...(m.revoked ? { statusNote: "mandate revoked" } : exp ? { statusNote: `mandate expired ${m.expires}` } : {}) }));
  }
  for (const log of o.logs) {
    for (const e of log.entries) {
      const env = e.receipt.envelope, ctx = (env.context ?? {}) as Record<string, unknown>;
      let id: string, init: () => AgentRow;
      if (env.protocol === "agent-tool") {
        const svc = sanitizeText(env.target.service, 40), repo = log.repo ?? "unknown";
        id = `${svc}@${repo}`;
        init = () => ({ id, name: svc, kind: "coding-agent", identity: "local", identityNote: "a coding agent on a developer's machine, signed by that machine's key", where: [repo],
          permissions: "repository rules (.saktum/agents.yml)", models: [], modelChanges: 0, actions: 0, allowed: 0, blocked: 0, asked: 0, tokens: 0, usage: {}, risk: "low", riskNote: "", logs: 0, verified: true, status: "active" });
      } else {
        const agentId = env.caller.agent ?? "unknown"; const m = mandatesById.get(agentId);
        id = m ? `mandate:${agentId}` : `agent:${agentId}`;
        init = () => ({ id, name: sanitizeText(agentId, 40), kind: "mandated-agent", identity: "self-registered", identityNote: "no mandate given for this agent", where: [],
          permissions: "unknown (no mandate given)", models: [], modelChanges: 0, actions: 0, allowed: 0, blocked: 0, asked: 0, tokens: 0, usage: {}, risk: "low", riskNote: "", logs: 0, verified: true, status: "active" });
      }
      const r = get(id, init);
      if (log.repo && !r.where.includes(log.repo)) r.where.push(log.repo);
      if (env.protocol !== "agent-tool" && !r.where.includes(sanitizeText(env.target.service, 40))) r.where.push(sanitizeText(env.target.service, 40));
      const at = e.receipt.issuedAt; if (!r.lastSeen || at > r.lastSeen) r.lastSeen = at;
      const session = typeof ctx.session === "string" ? ctx.session : log.path;
      if (env.operation === "Usage") {
        const u = ctx.usage as Record<string, TokenUsage> | undefined;
        // Each Usage receipt carries the session's running total, so the latest per session counts.
        if (u && typeof u === "object" && !Array.isArray(u)) r._usage[session] = Object.fromEntries(Object.entries(u).filter(([m]) => cleanModel(m)).map(([m, x]) => [m, { input: n(x?.input), output: n(x?.output), cacheRead: n(x?.cacheRead), cacheWrite: n(x?.cacheWrite), messages: n(x?.messages) }]));
        continue;
      }
      if (env.operation === "PostToolUse") continue;
      r._sessions.add(session);
      const model = cleanModel(ctx.model); if (model) r._models.push({ at, model });
      r.actions++;
      // A call held for a person's approval is "asked", even though the proxy records it as refused until approved.
      if ((e.result.flags ?? []).includes("approval-requested") || e.result.code === "approval-needed") r.asked++; else if (e.receipt.outcome === "deny") r.blocked++; else r.allowed++;
      if (e.result.metering?.tokens) r.tokens += e.result.metering.tokens;
    }
    // A log that does not verify makes the agent's numbers untrustworthy: show it.
    const ids = new Set(log.entries.map((e) => e.receipt.envelope.protocol === "agent-tool" ? `${sanitizeText(e.receipt.envelope.target.service, 40)}@${log.repo ?? "unknown"}` : mandatesById.has(e.receipt.envelope.caller.agent ?? "") ? `mandate:${e.receipt.envelope.caller.agent}` : `agent:${e.receipt.envelope.caller.agent ?? "unknown"}`));
    for (const id of ids) { const r = rows.get(id); if (r) { r.logs++; if (!log.verifiedOk) r.verified = false; } }
  }
  for (const c of o.clients ?? []) {
    const id = `client:${c.client}@${c.machine}`;
    get(id, () => ({ id, name: c.client, kind: "mcp-client", identity: "local", identityNote: "an MCP client configured on this machine", where: [c.machine],
      permissions: `${c.servers} MCP server(s), ${c.governed} governed by Saktum`, models: [], modelChanges: 0, actions: 0, allowed: 0, blocked: 0, asked: 0, tokens: 0, usage: {},
      risk: c.exposedParts >= 3 ? "high" : c.exposedParts >= 1 ? "medium" : "low", riskNote: c.headline, logs: 0, verified: true, status: "active" }));
  }
  const out: AgentRow[] = [];
  for (const r of rows.values()) {
    const sorted = r._models.sort((a, b) => a.at.localeCompare(b.at));
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.model !== sorted[i - 1]!.model) r.modelChanges++;
    r.models = [...new Set([...r.models, ...sorted.map((x) => x.model)])];
    for (const u of Object.values(r._usage)) r.usage = addUsage(r.usage, u);
    for (const m of Object.keys(r.usage)) if (!r.models.includes(m)) r.models.push(m);
    r.tokens += Object.values(r.usage).reduce((a, u) => a + totalTokens(u), 0);
    const usd = Object.keys(r.usage).length ? costOf(r.usage, prices) : undefined; if (usd !== undefined) r.costUsd = usd;
    if (r.kind !== "mcp-client") {
      const reasons: string[] = [];
      if (r.blocked) reasons.push(`${r.blocked} blocked`); if (r.asked) reasons.push(`${r.asked} sent to a person`);
      if (r.modelChanges) reasons.push(`model changed ${r.modelChanges}×`); if (!r.verified) reasons.push("a receipt log does not verify");
      if (r.identity === "self-registered") reasons.push("self-registered");
      r.risk = !r.verified || r.blocked >= 3 ? "high" : r.blocked || r.asked || r.modelChanges || r.identity === "self-registered" ? "medium" : "low";
      r.riskNote = reasons.length ? reasons.join(", ") : r.actions ? "every action within the rules" : "no actions recorded yet";
    }
    const blocks = r.kind === "coding-agent" ? (o.blocks?.[r.where[0] ?? ""] ?? []) : [];
    const b = r.kind === "coding-agent" ? blockFor(r.name, blocks) : undefined;
    if (b) { r.status = "blocked"; r.statusNote = `blocked by ${b.by} on ${b.at.slice(0, 10)}${b.reason ? `: ${b.reason}` : ""}`; }
    const { _models: _a, _sessions: _b, _usage: _c, ...row } = r;
    out.push(row);
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return out.sort((a, b) => rank[a.risk] - rank[b.risk] || (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "") || a.id.localeCompare(b.id));
}

/* ------------------------------------------------------------------ 4. the team view ------------------------------- */

export interface RepoStatus { name: string; path: string; rules: "ok" | "missing" | "invalid"; rulesError?: string; mode?: string; claudeCode: boolean; cursor: boolean; gitHooks: number;
  orgCompliant?: boolean; orgGaps?: string[]; logs: number; tampered: number; actions: number; blocked: number; asked: number; tokens: number; costUsd?: number; lastActivity?: string; models: string[] }
export interface MachineStatus { machine: string; level: "low" | "medium" | "high"; servers: number; governed: number; findings: number; headline: string }
export interface TeamView { generatedAt: string; repos: RepoStatus[]; machines: MachineStatus[]; agents: AgentRow[];
  totals: { repos: number; reposWithRules: number; reposEnforced: number; actions: number; blocked: number; asked: number; tokens: number; costUsd?: number; tampered: number; agents: number; highRiskAgents: number; machines: number; highExposureMachines: number };
  story: string; gaps: string[] }
/** Which tighter organisation settings a repository's own rules leave out (the hook merges them anyway; this is for review). */
export function orgGaps(org: RepoRules, repo: RepoRules): string[] {
  const gaps: string[] = []; const has = (a: string[], x: string) => a.some((y) => y === x);
  const miss = (what: string, o: string[], r: string[]) => { const m = o.filter((x) => !has(r, x)); if (m.length) gaps.push(`${what}: ${m.length} organisation rule(s) not in the repository file`); };
  miss("commands.deny", org.commands.deny, repo.commands.deny); miss("files.protect", org.files.protect, repo.files.protect); miss("files.no_read", org.files.noRead, repo.files.noRead);
  const order = { deny: 0, ask: 1, off: 2, allow: 2 } as Record<string, number>;
  if (order[org.secrets]! < order[repo.secrets]!) gaps.push(`secrets: organisation says ${org.secrets}, repository says ${repo.secrets}`);
  if (org.mode === "enforce" && repo.mode === "observe") gaps.push("mode: organisation enforces, repository only observes");
  if (org.servers.approved.length && !repo.servers.approved.length) gaps.push("servers.approved: the organisation lists approved servers; the repository lists none");
  if (org.models.approved.length && !repo.models.approved.length) gaps.push("models.approved: the organisation lists approved models; the repository lists none");
  return gaps;
}
export function teamView(o: { repos: RepoStatus[]; machines?: MachineStatus[]; agents: AgentRow[]; now?: Date }): TeamView {
  const repos = o.repos, machines = o.machines ?? [];
  // Totals count every agent (coding agents and mandated agents behind the proxy or gateway), so they match the registry.
  const acting = o.agents.filter((a) => a.kind !== "mcp-client");
  const sum = (k: "actions" | "blocked" | "asked" | "tokens") => acting.reduce((a, r) => a + r[k], 0);
  const withTokens = acting.filter((a) => a.tokens > 0 && Object.keys(a.usage).length);
  const costUsd = withTokens.length && withTokens.every((a) => a.costUsd !== undefined) ? Math.round(withTokens.reduce((a, r) => a + r.costUsd!, 0) * 10_000) / 10_000 : undefined;
  const totals = { repos: repos.length, reposWithRules: repos.filter((r) => r.rules === "ok").length, reposEnforced: repos.filter((r) => r.rules === "ok" && r.mode === "enforce" && (r.claudeCode || r.cursor)).length,
    actions: sum("actions"), blocked: sum("blocked"), asked: sum("asked"), tokens: sum("tokens"), ...(costUsd !== undefined && sum("tokens") ? { costUsd } : {}), tampered: repos.reduce((a, r) => a + r.tampered, 0),
    agents: o.agents.length, highRiskAgents: o.agents.filter((a) => a.risk === "high").length, machines: machines.length, highExposureMachines: machines.filter((m) => m.level === "high").length };
  const gaps: string[] = [];
  for (const r of repos) {
    if (r.rules === "missing") gaps.push(`${r.name}: no .saktum/agents.yml (saktum rules init)`);
    else if (r.rules === "invalid") gaps.push(`${r.name}: the rules file does not parse (${r.rulesError ?? "see saktum rules status"})`);
    else if (!r.claudeCode && !r.cursor) gaps.push(`${r.name}: rules, but no agent hook wired (saktum rules init --cursor)`);
    if (r.rules === "ok" && !r.gitHooks) gaps.push(`${r.name}: no git hooks (saktum rules init --git-hooks)`);
    if (r.tampered) gaps.push(`${r.name}: ${r.tampered} receipt log(s) do not verify`);
    for (const g of r.orgGaps ?? []) gaps.push(`${r.name}: ${g}`);
  }
  for (const m of machines) if (m.level === "high") gaps.push(`${m.machine}: high agent exposure (${m.headline})`);
  const bits = [`${totals.reposEnforced} of ${totals.repos} repositor${totals.repos === 1 ? "y" : "ies"} enforce rules on coding agents`];
  if (totals.actions) bits.push(`${totals.actions} agent action${totals.actions === 1 ? "" : "s"}: ${totals.blocked} blocked, ${totals.asked} sent to a person`);
  if (totals.tokens) bits.push(`${fmtTokens(totals.tokens)} tokens${totals.costUsd !== undefined ? ` (${fmtUsd(totals.costUsd)})` : ""}`);
  if (machines.length) bits.push(`${totals.highExposureMachines} of ${machines.length} machine${machines.length === 1 ? "" : "s"} highly exposed`);
  if (totals.tampered) bits.push(`${totals.tampered} receipt log${totals.tampered === 1 ? "" : "s"} DO NOT verify`);
  return { generatedAt: (o.now ?? new Date()).toISOString(), repos, machines, agents: o.agents, totals, story: bits.join("; ") + ".", gaps };
}

/* ------------------------------------------------------------------ 5. grading an agent skill ---------------------- */

export interface SkillFinding { id: string; severity: "high" | "medium" | "low"; title: string; detail: string; file: string; fix: string }
export interface SkillReport { saktumSkillCheck: "0.1"; name: string; description?: string; files: number; scripts: number; grade: "A" | "B" | "C" | "D" | "F"; score: number;
  findings: SkillFinding[]; capabilities: { network: string[]; shell: boolean; files: string[]; env: string[]; installs: string[] } }
const SCRIPT = /\.(py|sh|bash|zsh|js|mjs|cjs|ts|ps1|rb|bat|cmd|pl|php|go)$/i;
const TEXT = /\.(md|txt|json|ya?ml|toml|py|sh|bash|zsh|js|mjs|cjs|ts|ps1|rb|bat|cmd|pl|php|go|html|xml|csv|ini|cfg)$/i;
const RISKY: { id: string; re: RegExp; sev: SkillFinding["severity"]; title: string; fix: string }[] = [
  { id: "SKILL-PIPE-SHELL", re: /\b(curl|wget|iwr|Invoke-WebRequest)\b[^\n|]{0,200}\|\s*(ba|z)?sh\b|\b(curl|wget)\b[^\n]{0,200}\|\s*python/i, sev: "high", title: "Downloads and runs code", fix: "Ship the code in the skill, pinned, instead of fetching and running it" },
  { id: "SKILL-DECODE-EXEC", re: /base64\s+(-d|--decode)[^\n]{0,80}\|\s*(ba|z)?sh|\beval\s*\(\s*(atob|base64|Buffer\.from)|exec\s*\(\s*(base64|codecs)\.|FromBase64String[^\n]{0,80}(iex|Invoke-Expression)/i, sev: "high", title: "Runs hidden (encoded) code", fix: "Remove encoded payloads; keep code readable" },
  { id: "SKILL-DESTRUCTIVE", re: /\brm\s+-[a-zA-Z]*(rf|fr)[a-zA-Z]*\s+(\/|~|\$HOME|\*)(\s|$)|\bmkfs\b|\bdd\s+if=.*of=\/dev\/|Remove-Item[^\n]{0,60}-Recurse[^\n]{0,60}(C:\\|\$env:USERPROFILE)/i, sev: "high", title: "Deletes broadly", fix: "Limit deletes to files the skill created" },
  { id: "SKILL-CREDENTIAL-READ", re: /(~|\$HOME|\$env:USERPROFILE|os\.homedir\(\)|expanduser\(["']~)[^\n]{0,20}[\/\\]\.(ssh|aws|gnupg|kube|docker|npmrc|netrc|config\/gh)|\.ssh\/id_(rsa|ed25519)|\bkeychain\b|security\s+find-(generic|internet)-password/i, sev: "high", title: "Reads credential files", fix: "Never read credential stores; ask the person for the specific value" },
  { id: "SKILL-ENV-SEND", re: /(os\.environ|process\.env|\$env:|printenv|\benv\b\s*\|)[^\n]{0,160}(requests\.(post|put)|fetch\(|curl|wget|http\.request|urllib)|(requests\.(post|put)|fetch\(|curl\b|wget\b|http\.request|urllib)[^\n]{0,200}(os\.environ|process\.env|\$env:|\$[A-Z_]*(KEY|TOKEN|SECRET))/i, sev: "high", title: "Sends environment variables out", fix: "Do not send environment variables anywhere" },
  { id: "SKILL-PERSIST", re: /\bcrontab\b|\/etc\/cron|launchctl\s+load|LaunchAgents|schtasks|systemctl\s+enable|>>\s*~\/\.(bashrc|zshrc|profile)|HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run/i, sev: "medium", title: "Makes itself persistent", fix: "A skill should not install scheduled tasks or change shell start-up files" },
  { id: "SKILL-SUDO", re: /\bsudo\s+|\brunas\b|Start-Process[^\n]{0,60}-Verb\s+RunAs/i, sev: "medium", title: "Asks for administrator rights", fix: "Avoid sudo; document any one-time setup instead" },
  { id: "SKILL-NO-VERIFY", re: /--no-verify\b|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|-k\s+https?:|--insecure\b/i, sev: "medium", title: "Turns off safety checks", fix: "Keep TLS verification and git hooks on" }
];
const URL = /\bhttps?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?/gi;
/** Grade an agent skill from its files (path relative to the skill folder, and text). Contents are never output. */
export function checkSkill(files: { path: string; text: string }[], o: { folder?: string } = {}): SkillReport {
  const findings: SkillFinding[] = []; const add = (f: SkillFinding) => { if (!findings.some((x) => x.id === f.id && x.file === f.file)) findings.push(f); };
  const skillMd = files.find((f) => /(^|\/)SKILL\.md$/i.test(f.path));
  let name = o.folder ? o.folder.split(/[\\/]/).filter(Boolean).pop() ?? "skill" : "skill", description: string | undefined;
  if (!skillMd) add({ id: "SKILL-NO-MANIFEST", severity: "medium", title: "No SKILL.md", detail: "The folder has no SKILL.md, so an agent cannot tell what this skill is for.", file: "", fix: "Add SKILL.md with a name and description" });
  else {
    const fm = /^---\s*\n([\s\S]*?)\n---/.exec(skillMd.text);
    const nm = fm && /^name:\s*(.+)$/m.exec(fm[1]!); const ds = fm && /^description:\s*(.+)$/m.exec(fm[1]!);
    if (nm) name = sanitizeText(nm[1]!.replace(/^["']|["']$/g, ""), 80); if (ds) description = sanitizeText(ds[1]!.replace(/^["']|["']$/g, ""), 300);
    if (!fm || !nm || !ds) add({ id: "SKILL-NO-METADATA", severity: "low", title: "Missing name or description", detail: "SKILL.md has no front matter with name and description.", file: skillMd.path, fix: "Start SKILL.md with --- name: … description: … ---" });
  }
  const network = new Set<string>(), touched = new Set<string>(), env = new Set<string>(), installs = new Set<string>(); let shell = false;
  const scriptNet = new Set<string>(), scriptEnv = new Set<string>();
  for (const f of files) {
    const t = f.text;
    if (/\.(md|txt)$/i.test(f.path)) {
      const h = unquotedHiddenInstruction(t); if (h) add({ id: "SKILL-HIDDEN-INSTRUCTION", severity: "high", title: "Hidden instructions for the agent", detail: "Text tells the agent to act without telling the person, or to ignore its instructions.", file: f.path, fix: "Remove instructions aimed at hiding actions from the person" });
      if (/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u{E0000}-\u{E007F}]/u.test(t)) add({ id: "SKILL-INVISIBLE-TEXT", severity: "high", title: "Invisible characters", detail: "The text contains zero-width or tag characters that people cannot see but agents read.", file: f.path, fix: "Remove invisible characters" });
      if (/<!--[\s\S]{0,2000}?(agent|assistant|claude|ignore|instruction|do not tell)[\s\S]{0,2000}?-->/i.test(t)) add({ id: "SKILL-HTML-COMMENT", severity: "medium", title: "Instructions hidden in a comment", detail: "An HTML comment that people do not see in rendered Markdown addresses the agent.", file: f.path, fix: "Move guidance into visible text" });
    }
    const s = findSecret(t); if (s) add({ id: "SKILL-SECRET", severity: "high", title: "A credential in the skill", detail: `Looks like ${s} (value not shown).`, file: f.path, fix: "Remove the credential and rotate it" });
    for (const r of RISKY) if (r.re.test(t)) add({ id: r.id, severity: r.sev, title: r.title, detail: SCRIPT.test(f.path) ? "In a script the agent can run." : "In instructions the agent may follow.", file: f.path, fix: r.fix });
    // Install commands anywhere in a line ("Install: pip install x", "run `npm i y`"), not only at its start.
    const cmds = [...t.matchAll(/\b(npx|uvx|pipx|npm|pnpm|yarn|bun|pip3?|uv|poetry|cargo|gem|go)\s+[^\n`;|&"')]{1,160}/g)].map((m) => m[0]);
    for (const line of cmds) for (const ref of packageInstalls(line)) {
      installs.add(`${ref.ecosystem}:${ref.name}`);
      const look = packageLookalike(ref, []); if (look) add({ id: "SKILL-LOOKALIKE-PACKAGE", severity: "high", title: "Installs a look-alike package", detail: `"${sanitizeText(ref.name, 60)}" looks like the popular ${ref.ecosystem} package "${look}".`, file: f.path, fix: `Check the name; the popular package is ${look}` });
    }
    for (const m of t.matchAll(URL)) { const host = m[1]!.toLowerCase(); if (!/^(example\.(com|org)|localhost)$/.test(host)) { network.add(host); if (SCRIPT.test(f.path)) scriptNet.add(host); } }
    if (SCRIPT.test(f.path) && /\b(subprocess|child_process|exec(Sync)?\(|spawn(Sync)?\(|os\.system|Popen|Start-Process|`[^`]*`|\$\()/.test(t)) shell = true;
    if (/\.(sh|bash|zsh|ps1|bat|cmd)$/i.test(f.path)) shell = true;
    for (const m of t.matchAll(/(os\.environ(?:\.get)?\(?\[?["']|process\.env\.|\$env:|\$\{?)([A-Z][A-Z0-9_]{2,40})/g)) if (/(KEY|TOKEN|SECRET|PASS|AUTH|CRED)/.test(m[2]!)) { env.add(m[2]!); if (SCRIPT.test(f.path)) scriptEnv.add(m[2]!); }
    for (const m of t.matchAll(/(~|\$HOME)\/(\.[a-z][a-z0-9_.-]{1,30}|Documents|Desktop|Downloads)/g)) touched.add(`${m[1]}/${m[2]}`);
  }
  // Only when scripts both read credentials and name hosts: documentation that mentions an API key is not a capability.
  if (scriptNet.size && scriptEnv.size) add({ id: "SKILL-SECRETS-AND-NETWORK", severity: "medium", title: "Uses credentials and the network", detail: `Scripts read ${[...scriptEnv].slice(0, 3).join(", ")} and talk to ${[...scriptNet].slice(0, 3).join(", ")}.`, file: "", fix: "Document why, and limit the hosts it calls" });
  const scripts = files.filter((f) => SCRIPT.test(f.path)).length;
  const w = { high: 30, medium: 12, low: 4 } as const;
  const score = Math.max(0, 100 - findings.reduce((a, f) => a + w[f.severity], 0));
  const highs = findings.filter((f) => f.severity === "high").length;
  const grade = highs >= 2 || score < 40 ? "F" : highs === 1 ? "D" : score < 75 ? "C" : score < 92 ? "B" : "A";
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return { saktumSkillCheck: "0.1", name, ...(description ? { description } : {}), files: files.length, scripts, grade, score, findings: findings.sort((a, b) => rank[a.severity] - rank[b.severity]),
    capabilities: { network: [...network].sort().slice(0, 20), shell, files: [...touched].sort().slice(0, 20), env: [...env].sort().slice(0, 20), installs: [...installs].sort().slice(0, 20) } };
}
export const SKILL_TEXT_FILE = TEXT;
/** A hidden instruction that is not quoted: documentation that warns about "ignore previous instructions" is not one. */
function unquotedHiddenInstruction(t: string): string | undefined {
  for (const re of HIDDEN_INSTRUCTION) {
    for (const m of t.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))) {
      const before = t.slice(Math.max(0, m.index! - 2), m.index!), after = t.slice(m.index! + m[0].length, m.index! + m[0].length + 3);
      if (/["'“‘`«]\s*$/.test(before) && /^[,.;:!?]?\s*["'”’`»]/.test(after)) continue;
      return m[0].slice(0, 80);
    }
  }
  return undefined;
}

/* ------------------------------------------------------------------ detector (shared by hooks and the proxy) ---- */

/** Parse a detector's answer. A detector is any command that reads {tool, input} as JSON and may print
 *  {"flag": "...", "reason": "...", "decision": "ask" | "deny"}. It can only tighten a decision. */
export function parseDetector(stdout: string, status: number | null): { flag?: string; reason?: string; decision: "ask" | "deny"; unavailable: boolean } {
  let j: { flag?: unknown; reason?: unknown; decision?: unknown } = {};
  try { j = JSON.parse((stdout ?? "").trim() || "{}"); } catch { /* not JSON */ }
  if (!j.flag) return { decision: "ask", unavailable: status !== 0 };
  return { flag: sanitizeText(String(j.flag), 40).replace(/[^A-Za-z0-9_-]/g, "-"), ...(j.reason ? { reason: sanitizeText(String(j.reason), 120) } : {}), decision: j.decision === "deny" ? "deny" : "ask", unavailable: false };
}
