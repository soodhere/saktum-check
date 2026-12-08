// v0.22 commands and the shared hook path: every agent hook (Claude Code, Cursor, generic) decides the same way, with
// organisation rules merged in, optional OSV lookups for exact package versions, and optional detector signals.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, chmodSync, openSync, fstatSync, readSync, closeSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve, basename } from "node:path";
import { homedir } from "node:os";
import type { Command } from "commander";
import { loadOrCreateKey } from "@saktum/sign";
import {
  parseRepoRules, decideToolUse, mergeRules, packageInstalls, osvCheck, cursorHookInput, cursorHookOutput, genericHookInput, claudeCodeHookOutput,
  parsePushLines, gitPrePush, gitPreCommit, gitHookScript, managedSettings, managedSettingsPath, callsContribution, callsContributionUrl,
  findHiddenInstruction, sanitizeText, signReceipt, chainEntry, argumentsHash, parseReceiptLog, ENGINE_VERSION,
  blockDecision, lastModelOf, modelDecision, validApprovals, transcriptUsage,
  type HookDecision, type HookInput, type RepoRules, type SkillInfo
} from "@saktum/testkit-core";
import { findRules, appendReceiptLocked, receiptFileFor, expandLogs } from "./v021cmd.js";

async function readStdin(timeoutMs = 5000): Promise<string> {
  return new Promise((res) => {
    let data = ""; const t = setTimeout(() => res(data), timeoutMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => { data += c; if (data.length > 2_000_000) { clearTimeout(t); res(data); } });
    process.stdin.on("end", () => { clearTimeout(t); res(data); });
    process.stdin.on("error", () => { clearTimeout(t); res(data); });
  });
}

export interface HookOptions { rules?: string; orgRules?: string; detector?: string; /** v0.23: which agent asks (claude-code, cursor, or the generic hook's --agent), for blocks */ service?: string }
export interface Decided { root: string; rules: RepoRules; d: HookDecision; flags: string[]; model?: string }

/** v0.23: the end of a transcript (the model of the latest message), without reading a large file whole. */
function transcriptTail(path: string | undefined, bytes = 262_144): string {
  if (!path || typeof path !== "string") return "";
  try { const fd = openSync(path, "r"); try { const size = fstatSync(fd).size; const len = Math.min(bytes, size); const buf = Buffer.alloc(len); readSync(fd, buf, 0, len, size - len); return buf.toString("utf8"); } finally { closeSync(fd); } } catch { return ""; }
}
const readJson = (f: string): unknown => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined; } catch { return undefined; } };
export const blocksFile = (root: string) => join(root, ".saktum", "blocked.json");
export const modelApprovalsFile = (root: string) => join(root, ".saktum", "model-approvals.json");

/** Load the repository rules (found from the folder), the organisation baseline (--org-rules or SAKTUM_ORG_RULES), or
 *  both merged. undefined when neither exists (nothing to enforce). Throws with a plain message when a file is invalid. */
export function loadRules(cwd: string, o: HookOptions = {}): { root: string; rules: RepoRules } | undefined {
  const found = o.rules ? { root: cwd, file: o.rules } : findRules(cwd);
  const orgFile = o.orgRules ?? process.env.SAKTUM_ORG_RULES;
  const org = orgFile && existsSync(orgFile) ? parseRepoRules(readFileSync(orgFile, "utf8")) : undefined;
  if (!found && !org) return undefined;
  const repo = found ? parseRepoRules(readFileSync(found.file, "utf8")) : undefined;
  return { root: found?.root ?? cwd, rules: repo && org ? mergeRules(org, repo) : (repo ?? org)! };
}

/** The full decision: rules, then (only ever tightening) exact-version vulnerability lookups and detector signals. */
export async function decideHook(input: HookInput, o: HookOptions = {}): Promise<Decided | undefined> {
  const cwd = input.cwd ?? process.cwd();
  let loaded: { root: string; rules: RepoRules } | undefined;
  try { loaded = loadRules(cwd, o); }
  catch (e) { return { root: cwd, rules: undefined as unknown as RepoRules, d: { decision: "ask", reason: `the repository rules could not be read (${sanitizeText((e as Error).message, 200)}), so a person decides` }, flags: ["rules-unreadable"] }; }
  if (!loaded) return undefined;
  const { root, rules } = loaded;
  let d = decideToolUse(input, rules, root);
  const flags: string[] = [];
  // v0.23: an agent blocked in this repository is refused before anything else is considered.
  if (o.service && input.hook_event_name !== "PostToolUse") { const b = blockDecision(o.service, readJson(blocksFile(root))); if (b.decision === "deny") return { root, rules, d: b, flags: ["agent-blocked"] }; }
  // v0.23: the model behind this action, from the agent's own session record (Claude Code), and whether it is approved.
  const model = input.hook_event_name === "PostToolUse" ? undefined : lastModelOf(transcriptTail(input.transcript_path));
  const tighten = (to: "deny" | "ask", reason: string, rule: string) => { if (d.decision === "deny") return; if (to === "deny" || d.decision === "none") d = { decision: to, reason, rule }; };
  if (input.hook_event_name !== "PostToolUse" && rules.models.approved.length && rules.models.unapproved !== "off") {
    const md = modelDecision(model, rules, validApprovals(readJson(modelApprovalsFile(root))).valid);
    if (md.decision === "deny" || md.decision === "ask") tighten(md.decision, md.reason, md.rule ?? "models.approved");
    else if (md.approvedBy) flags.push("model-approved");
    if (!model) flags.push("model-unknown");
  }
  if (input.hook_event_name !== "PostToolUse" && input.tool_name === "Bash" && typeof input.tool_input.command === "string" && rules.packages.osv && rules.packages.vulnerable !== "off" && d.decision !== "deny") {
    const refs = packageInstalls(input.tool_input.command).filter((r) => !rules.packages.allow.includes(r.name));
    if (refs.some((r) => r.version)) {
      const hits = await osvCheck(refs, { timeoutMs: 2500 });
      if (hits === undefined) flags.push("osv-unavailable");
      else if (hits.length) tighten(rules.packages.vulnerable as "deny" | "ask", `known vulnerabilities in ${hits.map((h) => `${sanitizeText(h.ref.name, 60)}@${sanitizeText(h.ref.version ?? "", 30)} (${h.ids.slice(0, 3).join(", ")})`).join("; ")}`, "packages.vulnerable");
    }
  }
  const detector = o.detector ?? process.env.SAKTUM_DETECTOR;
  if (detector && input.hook_event_name !== "PostToolUse" && d.decision !== "deny") {
    const r = spawnSync(detector, { shell: true, input: JSON.stringify({ tool: input.tool_name, input: input.tool_input }), encoding: "utf8", timeout: 3000, maxBuffer: 1_000_000 });
    let j: { flag?: string; reason?: string; decision?: string } = {};
    try { j = JSON.parse((r.stdout ?? "").trim() || "{}"); } catch { /* not JSON */ }
    if (r.status !== 0 && !j.flag) flags.push("detector-unavailable");
    else if (j.flag) { const flag = sanitizeText(String(j.flag), 40).replace(/[^A-Za-z0-9_-]/g, "-"); flags.push(`detector:${flag}`);
      tighten(j.decision === "deny" ? "deny" : "ask", `a detector flagged this action (${flag}${j.reason ? `: ${sanitizeText(String(j.reason), 120)}` : ""})`, "detector"); }
  }
  return { root, rules, d, flags, ...(model ? { model } : {}) };
}

/** v0.23: Claude Code's Stop event: sign the session's model and token use as a Usage receipt (only when it changed). */
export async function writeUsageReceipt(input: HookInput & { transcript_path?: string }, o: HookOptions, service: string): Promise<void> {
  if (process.env.SAKTUM_HOOK_TEST === "1" || !input.transcript_path) return;
  let loaded: { root: string; rules: RepoRules } | undefined; try { loaded = loadRules(input.cwd ?? process.cwd(), o); } catch { return; }
  if (!loaded?.rules.receipts) return;
  let text = ""; try { if (statSync(input.transcript_path).size > 200_000_000) return; text = readFileSync(input.transcript_path, "utf8"); } catch { return; }
  const u = transcriptUsage(text); if (!u.messages) return;
  const file = receiptFileFor(loaded.root, loaded.rules.receipts, input.session_id);
  try {
    const prev = existsSync(file) ? parseReceiptLog(readFileSync(file, "utf8")).filter((e) => e.receipt.envelope.operation === "Usage").pop() : undefined;
    if (prev && JSON.stringify((prev.receipt.envelope.context as Record<string, unknown> | undefined)?.usage) === JSON.stringify(u.byModel)) return;
    const key = loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined); const { randomUUID } = await import("node:crypto");
    const total = Object.values(u.byModel).reduce((a, x) => a + x.input + x.output + x.cacheRead + x.cacheWrite, 0);
    appendReceiptLocked(file, (p) => chainEntry(p, signReceipt({ receiptFormat: "0.1",
      envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "agent-tool", operation: "Usage", tool: "session", caller: { agent: key.kid }, target: { service },
        argumentsHash: argumentsHash(u.byModel), timestamp: new Date().toISOString(), context: { usage: u.byModel, models: u.models, ...(input.session_id ? { session: sanitizeText(String(input.session_id), 80) } : {}) } },
      outcome: "allow", reason: `session usage: ${total} tokens across ${u.messages} model response(s) (${u.models.join(", ")})`, issuedAt: new Date().toISOString() }, key),
      { status: "ok", flags: ["usage"] }));
  } catch (e) { process.stderr.write(`Saktum: usage receipt not written (${sanitizeText((e as Error).message, 160)}).\n`); }
}

/** Sign and chain one receipt for a hook decision (or for an action that ran). */
export async function writeHookReceipt(x: Decided, input: HookInput, service: string): Promise<void> {
  const r = x.rules; if (!r?.receipts || process.env.SAKTUM_HOOK_TEST === "1") return;
  const post = input.hook_event_name === "PostToolUse";
  const d = post ? { decision: "none" as const, reason: "ran" } : x.d;
  try {
    const key = loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined);
    const flags = [...(d.decision === "ask" ? ["approval-requested"] : []), ...(r.mode === "observe" && d.decision !== "none" ? [`would-${d.decision}`] : []), ...(post ? [] : x.flags)];
    const blocked = d.decision === "deny" && r.mode === "enforce";
    const { randomUUID } = await import("node:crypto");
    appendReceiptLocked(receiptFileFor(x.root, r.receipts, input.session_id), (prev) => chainEntry(prev, signReceipt({ receiptFormat: "0.1",
      envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "agent-tool", operation: post ? "PostToolUse" : "PreToolUse", tool: sanitizeText(input.tool_name, 120), caller: { agent: key.kid }, target: { service },
        argumentsHash: argumentsHash(input.tool_input), timestamp: new Date().toISOString(), context: { rules: r.mode, ...(x.model && !post ? { model: x.model } : {}), ...(input.session_id ? { session: sanitizeText(String(input.session_id), 80) } : {}), ...("rule" in d && d.rule ? { rule: d.rule } : {}), ...(input.tool_use_id ? { toolUse: sanitizeText(String(input.tool_use_id), 80) } : {}), ...(input.session_id ? { session: sanitizeText(String(input.session_id), 80) } : {}) } },
      outcome: blocked ? "deny" : "allow", reason: post ? "the action ran" : d.decision === "none" ? "within the repository rules" : d.decision === "ask" ? `sent to a person: ${d.reason}` : d.reason, issuedAt: new Date().toISOString() }, key),
      { status: blocked ? "blocked" : "ok", ...(post ? { flags: ["ran"] } : flags.length ? { flags } : {}), ...("rule" in d && d.rule ? { code: d.rule.split(":")[0] } : {}), bom: { checks: ["repository-rules", ...(r.secrets !== "off" ? ["secrets"] : []), ...(r.packages.lookalike !== "off" ? ["packages"] : [])], decidedBy: `saktum ${ENGINE_VERSION} hook ${service}` } }));
  } catch (e) { process.stderr.write(`Saktum: receipt not written (${sanitizeText((e as Error).message, 160)}).\n`); }
}

/** The Claude Code hook (PreToolUse decides; PostToolUse records that it ran). */
export async function runClaudeCodeHook(o: HookOptions): Promise<void> {
  let input: HookInput;
  try { input = JSON.parse(await readStdin()) as HookInput; if (!input) return;
    if (input.hook_event_name === "Stop" || input.hook_event_name === "SessionEnd") { await writeUsageReceipt(input, o, "claude-code"); return; }
    if (typeof input.tool_name !== "string") return; } catch { return; }
  const x = await decideHook(input, { service: "claude-code", ...o });
  if (!x) return;
  if (!x.rules) { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: `Saktum: ${x.d.reason}.` } }) + "\n"); return; }
  await writeHookReceipt(x, input, "claude-code");
  const out = input.hook_event_name === "PostToolUse" ? undefined : claudeCodeHookOutput(x.d, x.rules.mode);
  if (out) process.stdout.write(out + "\n");
}

/* ------------------------------------------------------------------ skills (for exposure) ------------------------- */
const SCRIPT_EXT = /\.(py|sh|bash|zsh|js|mjs|cjs|ts|ps1|rb|bat|cmd|pl|php|go)$/i;
function walk(dir: string, depth: number, out: string[], cap = 500): void {
  if (depth < 0 || out.length >= cap) return;
  let names: string[] = []; try { names = readdirSync(dir); } catch { return; }
  for (const n of names) { if (n === "node_modules" || n.startsWith(".git")) continue; const p = join(dir, n); let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, depth - 1, out, cap); else out.push(p); if (out.length >= cap) return; }
}
/** Installed agent skills: user and project skill folders and plugin bundles. Reads SKILL.md to look for hidden
 *  instructions; contents are never output. */
export function findSkills(home: string, cwd: string): SkillInfo[] {
  const roots = [{ dir: join(home, ".claude", "skills"), source: "user skills" }, { dir: join(cwd, ".claude", "skills"), source: "project skills" }];
  const plugins = join(home, ".claude", "plugins");
  const found: SkillInfo[] = [];
  const addSkill = (dir: string, source: string) => {
    const md = join(dir, "SKILL.md"); if (!existsSync(md)) return;
    let text = ""; try { text = readFileSync(md, "utf8").slice(0, 200_000); } catch { /* unreadable */ }
    const files: string[] = []; walk(dir, 3, files, 300);
    found.push({ name: basename(dir), source, scripts: files.filter((f) => SCRIPT_EXT.test(f)).length, hidden: Boolean(findHiddenInstruction(text, { broad: true })) });
  };
  for (const r of roots) { let ds: string[] = []; try { ds = readdirSync(r.dir); } catch { continue; } for (const d of ds) addSkill(join(r.dir, d), r.source); }
  if (existsSync(plugins)) { const all: string[] = []; walk(plugins, 6, all, 3000); for (const f of all.filter((f) => basename(f) === "SKILL.md")) addSkill(resolve(f, ".."), "plugin skills"); }
  return found.slice(0, 500);
}

/* ------------------------------------------------------------------ servers a project uses ------------------------ */
/** MCP servers configured for this project: .mcp.json in the folder, and Claude Code's entries for this folder. */
export function projectServers(dir: string, home = homedir()): string[] {
  const names = new Set<string>();
  const add = (o: unknown) => { if (o && typeof o === "object") for (const k of Object.keys(o as Record<string, unknown>)) names.add(k); };
  try { add((JSON.parse(readFileSync(join(dir, ".mcp.json"), "utf8")) as { mcpServers?: unknown }).mcpServers); } catch { /* none */ }
  try { const j = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")) as { projects?: Record<string, { mcpServers?: unknown }> };
    const abs = resolve(dir); for (const [k, v] of Object.entries(j.projects ?? {})) if (resolve(k) === abs) add(v.mcpServers); } catch { /* none */ }
  return [...names].sort();
}

/* ------------------------------------------------------------------ registration ---------------------------------- */
export function registerV022(program: Command, h: { setExit: (n: number) => void }): void {
  const hook = program.commands.find((c) => c.name() === "hook")!;

  hook.command("cursor")
    .description("Cursor hook (beta): before shell commands, MCP tools and file reads, checks .saktum/agents.yml and answers allow, ask or deny; signs a receipt for each")
    .option("--rules <file>", "rules file (default: found from the workspace)")
    .option("--org-rules <file>", "organisation baseline rules, merged with the repository's (or SAKTUM_ORG_RULES)")
    .option("--detector <command>", "a command that flags risky actions (JSON in, {\"flag\":...} out); can only tighten")
    .action(async (o: HookOptions) => {
      h.setExit(0);
      let e: Record<string, unknown>;
      try { e = JSON.parse(await readStdin()) as Record<string, unknown>; } catch { process.stdout.write('{"permission":"allow"}\n'); return; }
      const input = cursorHookInput(e);
      const event = String(e.hook_event_name ?? "");
      if (!input) { process.stdout.write(event.startsWith("after") ? "{}\n" : '{"permission":"allow"}\n'); return; }
      const x = await decideHook(input, { service: "cursor", ...o });
      if (!x) { process.stdout.write(event === "afterFileEdit" ? "{}\n" : '{"permission":"allow"}\n'); return; }
      if (!x.rules) { process.stdout.write(JSON.stringify({ permission: "ask", userMessage: `Saktum: ${x.d.reason}.` }) + "\n"); return; }
      await writeHookReceipt(x, input, "cursor");
      process.stdout.write(cursorHookOutput(x.d, x.rules.mode, event) + "\n");
    });

  hook.command("generic")
    .description("A hook for any agent or wrapper: JSON on stdin ({\"command\":\"...\"} or {\"tool\":\"...\",\"input\":{...}}), a decision as JSON on stdout; exit 2 when denied")
    .option("--rules <file>", "rules file (default: found from the folder)")
    .option("--org-rules <file>", "organisation baseline rules (or SAKTUM_ORG_RULES)")
    .option("--detector <command>", "a command that flags risky actions; can only tighten")
    .option("--agent <name>", "agent name recorded in receipts", "agent")
    .action(async (o: HookOptions & { agent: string }) => {
      let j: Record<string, unknown>;
      try { j = JSON.parse(await readStdin()) as Record<string, unknown>; } catch { process.stdout.write('{"decision":"ask","reason":"Saktum: the hook input was not JSON"}\n'); h.setExit(0); return; }
      const input = genericHookInput(j);
      if (!input) { process.stdout.write('{"decision":"allow","reason":"nothing to decide"}\n'); h.setExit(0); return; }
      const x = await decideHook(input, { service: sanitizeText(o.agent, 40), ...o });
      if (!x) { process.stdout.write('{"decision":"allow","reason":"no rules here"}\n'); h.setExit(0); return; }
      if (x.rules) await writeHookReceipt(x, input, sanitizeText(o.agent, 40));
      const enforce = x.rules?.mode !== "observe";
      const decision = !enforce || x.d.decision === "none" ? "allow" : x.d.decision;
      process.stdout.write(JSON.stringify({ decision, reason: `Saktum: ${x.d.reason}${x.d.rule ? ` (${x.d.rule})` : ""}`, ...(x.flags.length ? { flags: x.flags } : {}) }) + "\n");
      h.setExit(decision === "deny" ? 2 : 0);
    });

  hook.command("git")
    .description("Git hooks (pre-push, pre-commit): refuse force pushes to protected branches and commits that add credentials, whichever agent or person runs git (exit 3 when a rule blocks)")
    .argument("<name>", "pre-push or pre-commit")
    .option("--org-rules <file>", "organisation baseline rules (or SAKTUM_ORG_RULES)")
    .action(async (name: string, o: HookOptions) => {
      const loaded = loadRules(process.cwd(), o);
      if (!loaded) { h.setExit(0); return; }
      const git = (args: string[]) => spawnSync("git", args, { encoding: "utf8", cwd: loaded.root, maxBuffer: 50_000_000 });
      let d: HookDecision;
      if (name === "pre-push") {
        const lines = parsePushLines(await readStdin(10_000));
        d = gitPrePush(lines, loaded.rules, (a, b) => { const r = git(["merge-base", "--is-ancestor", a, b]); return r.status === 0 || r.status === 128; /* unknown object: let git itself decide */ });
      } else if (name === "pre-commit") {
        const diff = git(["diff", "--cached", "-U0", "--no-color", "--no-ext-diff"]).stdout ?? "";
        const r = gitPreCommit(diff, loaded.rules); d = r.decision;
        if (r.hits.length) process.stderr.write(r.hits.map((x) => `  ${x.file}: ${x.kind}`).join("\n") + "\n");
      } else throw new Error("Use pre-push or pre-commit.");
      if (d.decision === "deny" && loaded.rules.mode === "enforce") { process.stderr.write(`Saktum: ${d.reason}${d.rule ? ` (${d.rule})` : ""}. Rules: .saktum/agents.yml\n`); h.setExit(3); return; }
      if (d.decision === "deny") process.stderr.write(`Saktum (observe): would block: ${d.reason}.\n`);
      h.setExit(0);
    });

  const rules = program.commands.find((c) => c.name() === "rules")!;
  rules.command("managed")
    .description("Managed settings that turn the Saktum hook on for every developer's Claude Code (deploy with your device management), with organisation rules as the baseline")
    .option("--os <os>", "macos, linux or windows", process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux")
    .option("--org-rules <path>", "where the organisation rules file will live on each machine (merged with each repository's rules)")
    .option("--only-managed-hooks", "only managed hooks may run (user and project hooks are ignored)", false)
    .option("--npx", "call saktum through npx instead of an installed saktum", false)
    .option("--out <file>", "write the JSON here")
    .action((o: { os: string; orgRules?: string; onlyManagedHooks: boolean; npx: boolean; out?: string }) => {
      if (!["macos", "linux", "windows"].includes(o.os)) throw new Error("--os must be macos, linux or windows.");
      const j = managedSettings({ saktum: o.npx ? `npx -y saktum@${ENGINE_VERSION}` : "saktum", orgRules: o.orgRules, onlyManagedHooks: o.onlyManagedHooks });
      const text = JSON.stringify(j, null, 2) + "\n";
      if (o.out) writeFileSync(o.out, text);
      process.stdout.write(`${text}\nDeploy to: ${managedSettingsPath(o.os as "macos")}\n(merge with any managed settings you already deploy; Claude Code applies managed settings above user and project settings)\n` +
        `${o.orgRules ? `Also deploy the organisation rules to ${sanitizeText(o.orgRules)} (start from: saktum rules init --no-hook, then edit).\n` : ""}` +
        `${o.npx ? "" : "Every machine needs saktum installed (npm install -g saktum). "}Check one machine with: saktum rules status\n`);
      h.setExit(0);
    });

  const receipts = program.commands.find((c) => c.name() === "receipts")!;
  receipts.command("contribute")
    .description("Anonymous totals of verified agent calls (counts only) you can choose to add to the public count; prints a pre-filled link, sends nothing")
    .argument("<logs...>", "receipt logs (.jsonl) or folders of them")
    .action((files: string[]) => {
      const logs = expandLogs(files).map((f) => parseReceiptLog(readFileSync(f, "utf8")));
      if (!logs.length) throw new Error("No receipt logs found.");
      const c = callsContribution(logs, ENGINE_VERSION);
      process.stdout.write(`Anonymous totals (counts only; no tools, names, reasons, keys or machines):\n${JSON.stringify(c)}\n\nOpen this link, check the text, and submit it to add them to the public count of verified agent calls. Nothing is sent unless you submit:\n${callsContributionUrl(c)}\n`);
      h.setExit(0);
    });
}

/* ------------------------------------------------------------------ rules init helpers ---------------------------- */
/** Add the Saktum hook to Cursor's hooks.json (project). Idempotent; other hooks kept. */
export function withCursorHook(j: Record<string, unknown>, command: string): { json: Record<string, unknown>; changed: boolean } {
  const hooks = { ...((j.hooks ?? {}) as Record<string, { command: string }[]>) };
  let changed = false;
  for (const ev of ["beforeShellExecution", "beforeMCPExecution", "beforeReadFile", "afterFileEdit"]) {
    const list = [...(hooks[ev] ?? [])];
    if (list.some((x) => String(x.command ?? "").includes("hook cursor"))) continue;
    list.push({ command }); hooks[ev] = list; changed = true;
  }
  return { json: { version: 1, ...j, hooks }, changed };
}
/** Install git hooks without replacing someone else's: an existing non-Saktum hook is left alone and reported. */
export function installGitHooks(dir: string, saktum: string): { installed: string[]; skipped: string[] } {
  const r = spawnSync("git", ["rev-parse", "--git-path", "hooks"], { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error("Not a git repository (git hooks need one).");
  const hooksDir = resolve(dir, (r.stdout ?? "").trim());
  mkdirSync(hooksDir, { recursive: true });
  const installed: string[] = [], skipped: string[] = [];
  for (const name of ["pre-push", "pre-commit"] as const) {
    const f = join(hooksDir, name);
    if (existsSync(f) && !readFileSync(f, "utf8").includes("saktum")) { skipped.push(name); continue; }
    writeFileSync(f, gitHookScript(name, saktum)); try { chmodSync(f, 0o755); } catch { /* Windows */ }
    installed.push(name);
  }
  return { installed, skipped };
}
