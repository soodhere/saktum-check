// Replay (v0.24): what your coding agent already did, checked against the rules, before you install anything.
// Reads Claude Code's local transcripts (JSON lines under ~/.claude/projects), takes every tool call the agent made,
// and asks the same decision function the live hook uses. Nothing is uploaded; commands are shown with secrets removed,
// and the shareable summary has counts only.
import { decideToolUse, type HookDecision, type RepoRules } from "./rules.js";
import { redactCommand } from "./redact.js";
import { sanitizeText } from "./safe.js";
import { cleanModel } from "./v023.js";

export interface ReplayAction { id: string; at: string; cwd: string; session: string; tool: string; input: Record<string, unknown> }
export interface ReplayUsage { model: string; input: number; output: number }

/** Tool calls (and token use) from one Claude Code transcript, within [since, until). Each tool call is counted once. */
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
      usage.push({ model, input: Number(u.input_tokens) || 0, output: Number(u.output_tokens) || 0 });
    }
    if (!Array.isArray(j.message.content)) continue;
    for (const c of j.message.content as { type?: string; id?: string; name?: string; input?: unknown }[]) {
      if (c?.type !== "tool_use" || typeof c.name !== "string") continue;
      const id = typeof c.id === "string" ? c.id : `${j.sessionId}:${t}:${actions.length}`;
      if (seen.has(id)) continue; seen.add(id);
      actions.push({ id, at: new Date(t).toISOString(), cwd: typeof j.cwd === "string" ? j.cwd : "", session: typeof j.sessionId === "string" ? j.sessionId : "", tool: c.name,
        input: c.input && typeof c.input === "object" ? c.input as Record<string, unknown> : {} });
    }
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
  saktumReplay: "0.1"; source: "claude-code"; from: string; to: string; rules: string;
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
  return { saktumReplay: "0.1", source: "claude-code", from: o.from, to: o.to, rules: o.rulesName,
    sessions: new Set(actions.map((a) => a.session)).size, projects: proj.size, actions: actions.length,
    blocked: { count: nb, top: top(blocked) }, asked: { count: na, top: top(asked) },
    byProject: [...proj.values()].sort((a, b) => b.blocked - a.blocked || b.asked - a.asked || b.actions - a.actions).slice(0, 8),
    models: [...tokens].map(([model, t]) => ({ model, tokens: t })).sort((a, b) => b.tokens - a.tokens).slice(0, 6), examples };
}

const fmt = (n: number) => n.toLocaleString("en-US");
const list = (xs: ReplayCount[]) => xs.map((x) => `${x.label} (${fmt(x.count)})`).join(", ");
export function replayText(r: ReplayReport, o: { details?: boolean } = {}): string {
  const head = `Your coding agent, ${r.from.slice(0, 10)} to ${r.to.slice(0, 10)} (Claude Code): ${fmt(r.actions)} actions in ${fmt(r.sessions)} sessions across ${fmt(r.projects)} project(s), checked against ${r.rules}.`;
  if (!r.actions) return `${head}\nNo agent actions found in this period. Try --days 90, or --transcripts <folder> if Claude Code keeps its history elsewhere.\n`;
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
