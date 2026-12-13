// Replay (v0.24): what your coding agent already did, checked against the rules, before you install anything.
// Reads Claude Code's local transcripts (JSON lines under ~/.claude/projects) and, since v0.25, Codex sessions
// (~/.codex/sessions), takes every tool call the agent made,
// and asks the same decision function the live hook uses. Nothing is uploaded; commands are shown with secrets removed,
// and the shareable summary has counts only.
import { decideToolUse, type HookDecision, type RepoRules } from "./rules.js";
import { redactCommand } from "./redact.js";
import { sanitizeText } from "./safe.js";
import { cleanModel } from "./v023.js";

export type ReplayAgent = "claude-code" | "codex";
export interface ReplayAction { id: string; at: string; cwd: string; session: string; tool: string; input: Record<string, unknown>; agent?: ReplayAgent }
export interface ReplayUsage { model: string; input: number; output: number; agent?: ReplayAgent; at?: string }

/** Tool calls (and token use) from one Claude Code transcript, within [since, until). Each tool call is counted once. */
/** Very large string inputs (a whole file an agent wrote) are cut to their first 64 KB, so years of history fit in memory. */
const CAP = 65_536;
function capInput(i: Record<string, unknown>): Record<string, unknown> {
  let big = false; for (const v of Object.values(i)) if (typeof v === "string" && v.length > CAP) { big = true; break; }
  if (!big) return i; const o: Record<string, unknown> = {}; for (const [k, v] of Object.entries(i)) o[k] = typeof v === "string" && v.length > CAP ? v.slice(0, CAP) : v; return o;
}
export function parseClaudeTranscript(text: string, o: { since?: number; until?: number; seen?: Set<string> } = {}): { actions: ReplayAction[]; usage: ReplayUsage[] } {
  const seen = o.seen ?? new Set<string>(); const actions: ReplayAction[] = []; const usage: ReplayUsage[] = []; const msgSeen = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.includes('"assistant"')) continue;
    let j: { type?: string; timestamp?: string; cwd?: string; sessionId?: string; message?: { id?: string; model?: unknown; content?: unknown; usage?: Record<string, unknown> } };
    try { j = JSON.parse(line); } catch { continue; }
    if (j.type !== "assistant" || !j.message) continue;
    const t = Date.parse(j.timestamp ?? ""); if (!Number.isFinite(t)) continue;
    if (o.since !== undefined && t < o.since) continue;
    if (o.until !== undefined && t >= o.until) continue;
    const model = cleanModel(j.message.model);
    if (model && j.message.usage && typeof j.message.id === "string" && !msgSeen.has(j.message.id)) {
      msgSeen.add(j.message.id); const u = j.message.usage;
      usage.push({ model, input: Number(u.input_tokens) || 0, output: Number(u.output_tokens) || 0, agent: "claude-code", at: new Date(t).toISOString() });
    }
    if (!Array.isArray(j.message.content)) continue;
    for (const c of j.message.content as { type?: string; id?: string; name?: string; input?: unknown }[]) {
      if (c?.type !== "tool_use" || typeof c.name !== "string") continue;
      const id = typeof c.id === "string" ? c.id : `${j.sessionId}:${t}:${actions.length}`;
      if (seen.has(id)) continue; seen.add(id);
      actions.push({ id, at: new Date(t).toISOString(), cwd: typeof j.cwd === "string" ? j.cwd : "", session: typeof j.sessionId === "string" ? j.sessionId : "", tool: c.name,
        input: c.input && typeof c.input === "object" ? capInput(c.input as Record<string, unknown>) : {}, agent: "claude-code" });
    }
  }
  return { actions, usage };
}

/* Codex CLI (v0.25): session files under ~/.codex/sessions (rollout-*.jsonl). Two layouts are read: newer files wrap each
   item as {timestamp, type, payload}; older files start with a session line and list items directly. Tool calls are
   mapped onto the same names the rules use (shell commands as Bash, patches as Edit), so one decision function serves
   both agents. */
const CODEX_SKIP = new Set(["update_plan", "view_image"]);
function codexCommand(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) return undefined;
  const a = v as string[];
  if (a.length >= 3 && /(^|\/)(ba|z)?sh$|^bash$|^powershell(\.exe)?$|^pwsh$/.test(a[0]!) && /^-l?c$|^-Command$/i.test(a[1]!)) return a.slice(2).join(" ");
  return a.join(" ");
}
function patchFiles(patch: string): string[] { return [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((m) => m[1]!.trim()); }
export function parseCodexSession(text: string, o: { since?: number; until?: number; seen?: Set<string>; file?: string } = {}): { actions: ReplayAction[]; usage: ReplayUsage[] } {
  const seen = o.seen ?? new Set<string>(); const actions: ReplayAction[] = []; const usage: ReplayUsage[] = [];
  let session = o.file ? o.file.replace(/\\/g, "/").split("/").pop()!.replace(/\.jsonl$/, "") : "codex", cwd = "", model = "", lastT = NaN, n = 0;
  const inRange = (t: number) => Number.isFinite(t) && (o.since === undefined || t >= o.since) && (o.until === undefined || t < o.until);
  const push = (t: number, tool: string, input: Record<string, unknown>, id?: string) => {
    if (!inRange(t)) return; const key = `codex:${session}:${id ?? n}`; n++; if (seen.has(key)) return; seen.add(key);
    actions.push({ id: key, at: new Date(t).toISOString(), cwd, session, tool, input, agent: "codex" });
  };
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let j: Record<string, unknown>; try { j = JSON.parse(line); } catch { continue; }
    const t0 = Date.parse(String(j.timestamp ?? "")); if (Number.isFinite(t0)) lastT = t0;
    const wrapped = j.payload && typeof j.payload === "object" && typeof j.type === "string";
    const kind = wrapped ? String(j.type) : "response_item"; const p = (wrapped ? j.payload : j) as Record<string, unknown>;
    if (kind === "session_meta" || (!wrapped && typeof j.id === "string" && "instructions" in j)) {
      if (typeof p.id === "string") session = sanitizeText(p.id, 80); if (typeof p.cwd === "string") cwd = p.cwd; continue;
    }
    if (kind === "turn_context") { if (typeof p.cwd === "string") cwd = p.cwd; const m = cleanModel(p.model); if (m) model = m; continue; }
    if (kind === "event_msg" && p.type === "token_count") {
      const u = (p.info as { last_token_usage?: Record<string, unknown> } | null)?.last_token_usage;
      if (u && model && inRange(lastT)) usage.push({ model, input: Number(u.input_tokens) || 0, output: Number(u.output_tokens) || 0, agent: "codex", at: new Date(lastT).toISOString() });
      continue;
    }
    if (kind !== "response_item") continue;
    const id = typeof p.call_id === "string" ? p.call_id : typeof p.id === "string" ? p.id : undefined;
    if (p.type === "local_shell_call") { const a = p.action as { command?: unknown; working_directory?: unknown } | undefined; const c = codexCommand(a?.command); if (c) push(lastT, "Bash", { command: c }, id); continue; }
    if (p.type === "custom_tool_call" && p.name === "apply_patch" && typeof p.input === "string") { for (const f of patchFiles(p.input).slice(0, 20)) push(lastT, "Edit", { file_path: f }, id ? `${id}:${f}` : undefined); continue; }
    if (p.type !== "function_call" || typeof p.name !== "string" || CODEX_SKIP.has(p.name)) continue;
    let args: Record<string, unknown> = {}; try { const a = typeof p.arguments === "string" ? JSON.parse(p.arguments) : p.arguments; if (a && typeof a === "object") args = a as Record<string, unknown>; } catch { /* not JSON */ }
    if (p.name === "shell" || p.name === "exec_command" || p.name === "container.exec" || p.name === "local_shell") {
      const c = codexCommand(args.command ?? args.cmd); if (c) push(lastT, "Bash", { command: c }, id); continue;
    }
    if (p.name === "apply_patch") { const patch = typeof args.input === "string" ? args.input : typeof args.patch === "string" ? args.patch : ""; for (const f of patchFiles(patch).slice(0, 20)) push(lastT, "Edit", { file_path: f }, id ? `${id}:${f}` : undefined); continue; }
    // MCP tools arrive as server__tool (or server.tool); give them the mcp__ name the rules use.
    const mcp = /^([A-Za-z0-9_-]+?)(?:__|\.)([A-Za-z0-9_.-]+)$/.exec(p.name);
    push(lastT, mcp ? `mcp__${mcp[1]}__${mcp[2]}` : sanitizeText(p.name, 80), args, id);
  }
  return { actions, usage };
}

const base = (p: string) => p.replace(/\\/g, "/").split("/").filter(Boolean).slice(-2).join("/");
/** A short, shareable name for what an action was (no arguments, no paths beyond the last two parts). */
export function actionLabel(a: Pick<ReplayAction, "tool" | "input">): string {
  const cmd = typeof a.input.command === "string" ? a.input.command : undefined;
  if (cmd !== undefined) {
    const c = cmd.trim();
    if (/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(c)) return "download piped into a shell";
    if (/^git\s+push\b/.test(c)) return /\s(--force|-f|--force-with-lease)(\s|$)/.test(c) ? "git push --force" : "git push";
    if (/^rm\s+-[a-z]*r[a-z]*f|^rm\s+-[a-z]*f[a-z]*r/.test(c)) return "rm -rf";
    if (/\b(drop\s+(table|database)|truncate\s+table)\b/i.test(c)) return "dropping tables";
    const words = c.split(/\s+/).filter((w) => /^[a-z][a-z0-9._-]*$/i.test(w)).slice(0, 2);
    return words.length ? words.join(" ") : `${a.tool} command`;
  }
  const file = [a.input.file_path, a.input.path, a.input.notebook_path].find((x) => typeof x === "string") as string | undefined;
  if (file) {
    if (/(^|[\\/])\.env(\.|$)/.test(file)) return `${a.tool} .env files`;
    if (/\.github[\\/]workflows[\\/]/.test(file)) return `${a.tool} CI workflows`;
    if (/(^|[\\/])(id_rsa|id_ed25519|\.npmrc|\.pypirc|credentials)(\.|$)/.test(file)) return `${a.tool} credential files`;
    return `${a.tool} ${sanitizeText(base(file), 60)}`;
  }
  return sanitizeText(a.tool, 80);
}
/** What can be shown on this machine: the command with secrets removed, or the file's last two path parts. */
export function actionDetail(a: Pick<ReplayAction, "tool" | "input">): string {
  if (typeof a.input.command === "string") { const parts = a.input.command.trim().split(/\s+/); return redactCommand(parts[0], parts.slice(1)); }
  const file = [a.input.file_path, a.input.path].find((x) => typeof x === "string") as string | undefined;
  return file ? `${a.tool} …/${sanitizeText(base(file), 80)}` : sanitizeText(a.tool, 80);
}

export interface ReplayCount { label: string; count: number; rule?: string }
export interface ReplayExample { decision: "deny" | "ask"; label: string; detail: string; project: string; at: string }
export interface ReplayReport {
  saktumReplay: "0.1"; source: "claude-code" | "codex" | "several"; agents?: { agent: ReplayAgent; actions: number }[]; from: string; to: string; rules: string;
  sessions: number; projects: number; actions: number;
  blocked: { count: number; top: ReplayCount[] }; asked: { count: number; top: ReplayCount[] };
  byProject: { name: string; actions: number; blocked: number; asked: number }[];
  models: { model: string; tokens: number }[];
  examples: ReplayExample[];
}
const top = (m: Map<string, ReplayCount>, n = 8) => [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, n);

/** Check every past action against the rules, the way the live hook would have. */
export function replayActions(actions: ReplayAction[], rules: RepoRules, o: { from: string; to: string; rulesName: string; usage?: ReplayUsage[]; decide?: (a: ReplayAction) => HookDecision }): ReplayReport {
  const decide = o.decide ?? ((a: ReplayAction) => decideToolUse({ tool_name: a.tool, tool_input: a.input, cwd: a.cwd, hook_event_name: "PreToolUse" }, rules, a.cwd || "/"));
  const blocked = new Map<string, ReplayCount>(), asked = new Map<string, ReplayCount>(); const proj = new Map<string, { name: string; actions: number; blocked: number; asked: number }>();
  const examples: ReplayExample[] = []; let nb = 0, na = 0;
  for (const a of actions) {
    const name = sanitizeText(base(a.cwd).split("/").pop() || "(unknown)", 60);
    const p = proj.get(a.cwd) ?? { name, actions: 0, blocked: 0, asked: 0 }; p.actions++; proj.set(a.cwd, p);
    let d: HookDecision; try { d = decide(a); } catch { continue; }
    if (d.decision === "none") continue;
    const label = actionLabel(a); const m = d.decision === "deny" ? blocked : asked;
    const c = m.get(label) ?? { label, count: 0, ...(d.rule ? { rule: sanitizeText(d.rule, 120) } : {}) }; c.count++; m.set(label, c);
    if (d.decision === "deny") { nb++; p.blocked++; } else { na++; p.asked++; }
    if (examples.filter((e) => e.decision === d.decision).length < 6 && !examples.some((e) => e.label === label)) examples.push({ decision: d.decision, label, detail: actionDetail(a), project: name, at: a.at });
  }
  const tokens = new Map<string, number>(); for (const u of o.usage ?? []) tokens.set(u.model, (tokens.get(u.model) ?? 0) + u.input + u.output);
  const perAgent = new Map<ReplayAgent, number>(); for (const a of actions) perAgent.set(a.agent ?? "claude-code", (perAgent.get(a.agent ?? "claude-code") ?? 0) + 1);
  const agents = [...perAgent].map(([agent, n]) => ({ agent, actions: n })).sort((a, b) => b.actions - a.actions);
  return { saktumReplay: "0.1", source: agents.length > 1 ? "several" : agents[0]?.agent ?? "claude-code", agents, from: o.from, to: o.to, rules: o.rulesName,
    sessions: new Set(actions.map((a) => a.session)).size, projects: proj.size, actions: actions.length,
    blocked: { count: nb, top: top(blocked) }, asked: { count: na, top: top(asked) },
    byProject: [...proj.values()].sort((a, b) => b.blocked - a.blocked || b.asked - a.asked || b.actions - a.actions).slice(0, 8),
    models: [...tokens].map(([model, t]) => ({ model, tokens: t })).sort((a, b) => b.tokens - a.tokens).slice(0, 6), examples };
}

const fmt = (n: number) => n.toLocaleString("en-US");
export const AGENT_NAME: Record<ReplayAgent, string> = { "claude-code": "Claude Code", codex: "Codex" };
const list = (xs: ReplayCount[]) => xs.map((x) => `${x.label} (${fmt(x.count)})`).join(", ");
export function replayText(r: ReplayReport, o: { details?: boolean } = {}): string {
  const who = (r.agents?.length ? r.agents : [{ agent: r.source === "codex" ? "codex" : "claude-code", actions: r.actions }]).map((a) => AGENT_NAME[a.agent as ReplayAgent] ?? a.agent).join(" and ");
  const head = `Your coding agent, ${r.from.slice(0, 10)} to ${r.to.slice(0, 10)} (${who}): ${fmt(r.actions)} actions in ${fmt(r.sessions)} sessions across ${fmt(r.projects)} project(s), checked against ${r.rules}.`;
  if (!r.actions) return `${head}\nNo agent actions found in this period. Try --days 90, or --transcripts / --codex-sessions <folder> if your agent keeps its history elsewhere.\n`;
  const lines = [head, "",
    `  ✗ ${fmt(r.blocked.count)} would have been blocked${r.blocked.count ? `: ${list(r.blocked.top)}` : ""}`,
    `  ? ${fmt(r.asked.count)} would have needed a person's yes${r.asked.count ? `: ${list(r.asked.top)}` : ""}`,
    `  ✓ ${fmt(r.actions - r.blocked.count - r.asked.count)} would have gone ahead as normal`];
  if (r.byProject.length > 1) lines.push("", "By project:", ...r.byProject.map((p) => `  ${p.name.padEnd(28)} ${fmt(p.actions).padStart(7)} actions  ${fmt(p.blocked).padStart(4)} blocked  ${fmt(p.asked).padStart(5)} asked`));
  if (r.models.length) lines.push("", `Models: ${r.models.map((m) => `${m.model} (${fmt(m.tokens)} tokens)`).join(", ")}`);
  if (o.details !== false && r.examples.length) lines.push("", "Examples (secrets removed):", ...r.examples.map((e) => `  ${e.decision === "deny" ? "✗" : "?"} ${e.at.slice(0, 10)}  ${e.project}: ${e.detail}`));
  lines.push("", "Nothing left this machine. To have these checked from now on, in a repository: npx saktum rules init --git-hooks",
    "To share the numbers (counts only): npx saktum replay --markdown");
  return lines.join("\n") + "\n";
}
/** Counts only: safe to paste into a team channel, an issue or a post. */
export function replayMarkdown(r: ReplayReport): string {
  return [`**What our coding agent did, ${r.from.slice(0, 10)} to ${r.to.slice(0, 10)}** (replayed against ${r.rules} with Saktum, locally)`, "",
    `- ${fmt(r.actions)} actions in ${fmt(r.sessions)} sessions across ${fmt(r.projects)} project(s)`,
    `- **${fmt(r.blocked.count)}** would have been blocked${r.blocked.count ? `: ${list(r.blocked.top.slice(0, 5))}` : ""}`,
    `- **${fmt(r.asked.count)}** would have needed a person's yes${r.asked.count ? `: ${list(r.asked.top.slice(0, 5))}` : ""}`, "",
    "_Run it on your own history: `npx saktum replay`_", ""].join("\n");
}
