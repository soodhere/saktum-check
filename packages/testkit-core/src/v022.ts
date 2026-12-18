// v0.22: closing the gaps found in the 7 Dec competitive review. Pure functions; the CLI handles files, git and output.
//  1. More coding agents: Cursor hooks and a generic JSON hook for any agent that can call a command before acting.
//  2. Git hooks: the backstop that works whichever agent (or person) runs git: force pushes to protected branches and
//     credentials in commits.
//  3. Organisation rules: one baseline for every repository (managed settings), merged with each repository's rules.
//     Merging only tightens.
//  4. Opt-in north star: anonymous totals of verified agent calls a person may choose to share (counts only).
import { findSecret } from "./guards.js";
import { sanitizeText } from "./safe.js";
import { verifyReceiptsWithTrust } from "./v018.js";
import { pathMatch, type HookDecision, type HookInput, type RepoRules } from "./rules.js";
import type { ReceiptLogEntry } from "./receipts.js";

/* ------------------------------------------------------------------ 1. other coding agents ----------------------- */

/** Cursor hook events (beta; field names can differ between Cursor versions, so this reads them tolerantly). Cursor
 *  has no hook before a file edit, only after it: protected files are still enforced by the git hooks and in review. */
export interface CursorEvent {
  hook_event_name?: string; command?: string; cwd?: string; file_path?: string; tool_name?: string; tool_input?: unknown; server?: string; url?: string;
  conversation_id?: string; generation_id?: string; workspace_roots?: string[]; [k: string]: unknown;
}
const mcpName = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 60) || "server";
/** Translate a Cursor hook event into the common hook input (undefined: not an event the rules decide on). */
export function cursorHookInput(e: CursorEvent): HookInput | undefined {
  const ev = e.hook_event_name ?? "";
  const session = e.conversation_id ? String(e.conversation_id) : undefined;
  const cwd = e.cwd ?? e.workspace_roots?.[0];
  if (ev === "beforeShellExecution" && typeof e.command === "string") return { tool_name: "Bash", tool_input: { command: e.command }, cwd, session_id: session, hook_event_name: "PreToolUse" };
  if (ev === "beforeReadFile" && typeof e.file_path === "string") return { tool_name: "Read", tool_input: { file_path: e.file_path }, cwd, session_id: session, hook_event_name: "PreToolUse" };
  if (ev === "beforeMCPExecution" && typeof e.tool_name === "string") {
    let input: Record<string, unknown> = {};
    if (typeof e.tool_input === "string") { try { input = JSON.parse(e.tool_input) as Record<string, unknown>; } catch { input = { raw: e.tool_input }; } }
    else if (e.tool_input && typeof e.tool_input === "object") input = e.tool_input as Record<string, unknown>;
    const server = typeof e.server === "string" ? e.server : typeof e.url === "string" ? (() => { try { return new URL(e.url!).hostname; } catch { return "remote"; } })() : "server";
    return { tool_name: `mcp__${mcpName(server)}__${mcpName(e.tool_name)}`, tool_input: input, cwd, session_id: session, hook_event_name: "PreToolUse" };
  }
  if (ev === "afterFileEdit" && typeof e.file_path === "string") return { tool_name: "Edit", tool_input: { file_path: e.file_path }, cwd, session_id: session, hook_event_name: "PostToolUse" };
  return undefined;
}
/** Cursor's answer: permission allow | deny | ask, with a message for the person and one for the agent. */
export function cursorHookOutput(d: HookDecision, mode: RepoRules["mode"], event: string): string {
  if (event === "afterFileEdit") return "{}";
  const permission = mode === "observe" || d.decision === "none" ? "allow" : d.decision === "ask" && event === "beforeReadFile" ? "deny" : d.decision;
  const msg = d.decision === "none" ? undefined : `Saktum: ${d.reason}${d.rule ? ` (${d.rule})` : ""}.`;
  return JSON.stringify({ permission, continue: true, ...(msg && permission !== "allow" ? { userMessage: msg, agentMessage: `${msg} Choose a safer way or ask the person.` } : {}) });
}

/** A generic hook for any agent or wrapper: {"tool":"Bash","input":{"command":"..."}} or {"command":"..."} in; out
 *  {"decision":"deny|ask|allow","reason":"..."}; exit code 2 for deny (a common convention for blocking hooks). */
export function genericHookInput(j: Record<string, unknown>): HookInput | undefined {
  if (typeof j.command === "string") return { tool_name: "Bash", tool_input: { command: j.command }, cwd: typeof j.cwd === "string" ? j.cwd : undefined, session_id: typeof j.session === "string" ? j.session : undefined, hook_event_name: "PreToolUse" };
  if (typeof j.tool === "string") return { tool_name: j.tool, tool_input: (j.input && typeof j.input === "object" ? j.input : {}) as Record<string, unknown>, cwd: typeof j.cwd === "string" ? j.cwd : undefined, session_id: typeof j.session === "string" ? j.session : undefined, hook_event_name: "PreToolUse" };
  if (typeof j.tool_name === "string") return j as unknown as HookInput;
  return undefined;
}

/* ------------------------------------------------------------------ 2. git hooks ---------------------------------- */

export interface PushLine { localRef: string; localSha: string; remoteRef: string; remoteSha: string }
export function parsePushLines(stdin: string): PushLine[] {
  return stdin.split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p.length === 4).map(([localRef, localSha, remoteRef, remoteSha]) => ({ localRef: localRef!, localSha: localSha!, remoteRef: remoteRef!, remoteSha: remoteSha! }));
}
const ZERO = /^0+$/;
/** pre-push: refuse rewriting or deleting a protected branch. isAncestor(a, b) is true when a is an ancestor of b. */
export function gitPrePush(lines: PushLine[], rules: RepoRules, isAncestor: (a: string, b: string) => boolean): HookDecision {
  if (rules.git.forcePush === "off") return { decision: "none", reason: "git rules off" };
  for (const l of lines) {
    const branch = l.remoteRef.replace(/^refs\/heads\//, "");
    if (!rules.git.protectedBranches.some((p) => pathMatch(p, branch) || p === branch)) continue;
    if (ZERO.test(l.localSha)) return { decision: "deny", reason: `deleting the protected branch ${sanitizeText(branch, 80)} is blocked by the repository rules`, rule: "git.protected_branches" };
    if (!ZERO.test(l.remoteSha) && !isAncestor(l.remoteSha, l.localSha))
      return { decision: "deny", reason: `this push rewrites the history of the protected branch ${sanitizeText(branch, 80)} (a force push)`, rule: "git.force_push" };
  }
  return { decision: "none", reason: "push within the repository rules" };
}
/** pre-commit: credentials added in the staged changes (git diff --cached -U0), outside secrets_except. Values are
 *  never returned: only the file and the kind of credential. */
export function gitPreCommit(diff: string, rules: RepoRules): { decision: HookDecision; hits: { file: string; kind: string }[] } {
  if (rules.git.secrets === "off") return { decision: { decision: "none", reason: "git secrets check off" }, hits: [] };
  const hits: { file: string; kind: string }[] = [];
  let file = "";
  for (const line of diff.split("\n")) {
    const m = line.match(/^\+\+\+ b\/(.+)$/); if (m) { file = m[1]!; continue; }
    if (!line.startsWith("+") || line.startsWith("+++") || !file) continue;
    if (rules.secretsExcept.some((p) => pathMatch(p, file))) continue;
    const kind = findSecret(line.slice(1));
    if (kind && !hits.some((h) => h.file === file && h.kind === kind)) hits.push({ file: sanitizeText(file, 160), kind });
    if (hits.length >= 20) break;
  }
  return { decision: hits.length ? { decision: "deny", reason: `this commit adds ${hits.length} credential(s) (${[...new Set(hits.map((h) => h.kind))].join(", ")}); values are not shown`, rule: "git.secrets" } : { decision: "none", reason: "no credentials added" }, hits };
}
/** The script text for .git/hooks/<name> (POSIX sh; Git for Windows runs it too). */
export function gitHookScript(name: "pre-push" | "pre-commit" | "commit-msg", saktum: string): string {
  return `#!/bin/sh
# Saktum ${name} hook (saktum rules init --git-hooks). Repository rules: .saktum/agents.yml
# Blocks only when a rule says so (exit 3). If saktum cannot run, it warns and lets git continue: a broken tool
# must not stop work. People can skip it with --no-verify; the agent rules ask before that.
${saktum} hook git ${name} "$@"
code=$?
if [ "$code" -eq 3 ]; then exit 1; fi
if [ "$code" -ne 0 ]; then echo "Saktum ${name} hook did not run (exit $code); not blocking. Check: saktum rules status" >&2; fi
exit 0
`;
}

/* ------------------------------------------------------------------ 3. organisation rules ------------------------- */

const strict = <T extends string>(order: readonly T[], a: T, b: T): T => (order.indexOf(a) <= order.indexOf(b) ? a : b);
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
/** Merge an organisation baseline with a repository's rules. The result is at least as strict as each: lists are
 *  combined, the stricter setting wins, and a repository cannot approve a server the organisation did not. */
export function mergeRules(org: RepoRules, repo: RepoRules): RepoRules {
  const approved = org.servers.approved.length && repo.servers.approved.length ? repo.servers.approved.filter((x) => org.servers.approved.some((o) => o.toLowerCase() === x.toLowerCase())) : org.servers.approved.length ? org.servers.approved : repo.servers.approved;
  return {
    version: 1, mode: org.mode === "enforce" || repo.mode === "enforce" ? "enforce" : "observe",
    commands: { deny: union(org.commands.deny, repo.commands.deny), ask: union(org.commands.ask, repo.commands.ask) },
    files: { protect: union(org.files.protect, repo.files.protect), ask: union(org.files.ask, repo.files.ask), noRead: union(org.files.noRead, repo.files.noRead),
      outsideRepo: strict(["deny", "ask", "allow"] as const, org.files.outsideRepo, repo.files.outsideRepo) },
    tools: { deny: union(org.tools.deny, repo.tools.deny), ask: union(org.tools.ask, repo.tools.ask) },
    secrets: strict(["deny", "ask", "off"] as const, org.secrets, repo.secrets), secretsExcept: union(org.secretsExcept, repo.secretsExcept),
    ...(repo.receipts ?? org.receipts ? { receipts: repo.receipts ?? org.receipts } : {}),
    packages: { lookalike: strict(["deny", "ask", "off"] as const, org.packages.lookalike, repo.packages.lookalike), vulnerable: strict(["deny", "ask", "off"] as const, org.packages.vulnerable, repo.packages.vulnerable),
      osv: org.packages.osv || repo.packages.osv, allow: union(org.packages.allow, repo.packages.allow) },
    servers: { approved, unlisted: strict(["deny", "ask", "off"] as const, org.servers.unlisted, repo.servers.unlisted) },
    models: { approved: org.models.approved.length && repo.models.approved.length ? repo.models.approved.filter((x) => org.models.approved.some((o) => o.toLowerCase() === x.toLowerCase())) : org.models.approved.length ? org.models.approved : repo.models.approved,
      unapproved: strict(["deny", "ask", "off"] as const, org.models.unapproved, repo.models.unapproved) },
    cost: { prices: { ...repo.cost.prices, ...org.cost.prices } },
    limits: [...(org.limits ?? []), ...(repo.limits ?? [])],
    git: { protectedBranches: union(org.git.protectedBranches, repo.git.protectedBranches), forcePush: strict(["deny", "off"] as const, org.git.forcePush, repo.git.forcePush), secrets: strict(["deny", "off"] as const, org.git.secrets, repo.git.secrets) }
  };
}

/** Where Claude Code reads managed settings, which an administrator deploys to every developer machine (Claude Code
 *  merges them above user and project settings). */
export function managedSettingsPath(os: "macos" | "linux" | "windows"): string {
  return os === "macos" ? "/Library/Application Support/ClaudeCode/managed-settings.json" : os === "windows" ? "C:\\Program Files\\ClaudeCode\\managed-settings.json" : "/etc/claude-code/managed-settings.json";
}
/** Managed settings that turn the Saktum hook on for every developer, with an organisation rules file as the baseline
 *  for repositories that have none (or are merged with theirs). Optionally only managed hooks may run. */
export function managedSettings(o: { saktum: string; orgRules?: string; onlyManagedHooks?: boolean }): Record<string, unknown> {
  const cmd = `${o.saktum} hook claude-code${o.orgRules ? ` --org-rules "${o.orgRules.replace(/"/g, "")}"` : ""}`;
  return { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: cmd }] }], PostToolUse: [{ hooks: [{ type: "command", command: cmd }] }], Stop: [{ hooks: [{ type: "command", command: cmd }] }] }, ...(o.onlyManagedHooks ? { allowManagedHooksOnly: true } : {}) };
}

/* ------------------------------------------------------------------ 4. opt-in north star -------------------------- */

/** Anonymous totals of governed agent calls a person may choose to share: counts and fixed labels only, no tools,
 *  names, reasons, keys or machines. Only calls in logs that verify (signatures and hash chain intact) count as
 *  verified. Shared only when the person opens the pre-filled issue and submits it. */
export interface CallsContribution { saktumCalls: "0.1"; version: string; week: string; verifiedCalls: number; calls: number; blocked: number; asked: number; logs: number; verifiedLogs: number; protocols: Record<string, number> }
export const CONTRIBUTION_PROTOCOLS = ["mcp", "a2a", "http", "agent-tool"] as const;
export function callsContribution(logs: ReceiptLogEntry[][], version: string, now = new Date()): CallsContribution {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
  const week = `${d.getUTCFullYear()}-W${String(Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7)).padStart(2, "0")}`;
  let calls = 0, verifiedCalls = 0, blocked = 0, asked = 0, verifiedLogs = 0;
  const protocols: Record<string, number> = {};
  for (const l of logs) {
    const decisions = l.filter((e) => e.receipt.envelope.operation !== "PostToolUse" && e.receipt.envelope.operation !== "Usage");
    const ok = l.length > 0 && ["VERIFIED", "INCOMPLETE"].includes(verifyReceiptsWithTrust(l, undefined).outcome);   // signatures and hash chain intact
    calls += decisions.length; if (ok) { verifiedCalls += decisions.length; verifiedLogs++; }
    blocked += decisions.filter((e) => e.receipt.outcome === "deny").length;
    asked += decisions.filter((e) => (e.result.flags ?? []).includes("approval-requested")).length;
    for (const e of decisions) { const p = (CONTRIBUTION_PROTOCOLS as readonly string[]).includes(e.receipt.envelope.protocol) ? e.receipt.envelope.protocol : "other"; protocols[p] = (protocols[p] ?? 0) + 1; }
  }
  return { saktumCalls: "0.1", version, week, verifiedCalls, calls, blocked, asked, logs: logs.length, verifiedLogs, protocols };
}
export function callsContributionUrl(c: CallsContribution, repo = "soodhere/saktum-index"): string {
  const body = ["Anonymous totals from `saktum receipts contribute` (counts only: no tools, names, reasons, keys or machines). Submitting adds them to the public count of verified agent calls.", "", "```json", JSON.stringify(c, null, 1), "```", "", "Your GitHub username shows on this issue; the totals do not identify anyone. Close this tab to share nothing."].join("\n");
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent("Verified calls contribution")}&body=${encodeURIComponent(body)}`;
}
