// v0.22 commands and the shared hook path: every agent hook (Claude Code, Cursor, generic) decides the same way, with
// organisation rules merged in, optional OSV lookups for exact package versions, and optional detector signals.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, chmodSync, openSync, fstatSync, readSync, closeSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { sign as edSign } from "node:crypto";
import { join, resolve, basename } from "node:path";
import { homedir } from "node:os";
import type { Command } from "commander";
import { loadOrCreateKey } from "@saktum/sign";
import {
  parseRepoRules, decideToolUse, mergeRules, packageInstalls, osvCheck, cursorHookInput, cursorHookOutput, genericHookInput, claudeCodeHookOutput,
  parsePushLines, gitPrePush, gitPreCommit, gitHookScript, managedSettings, managedSettingsPath, callsContribution, callsContributionUrl,
  findHiddenInstruction, sanitizeText, receiptTrailer, RECEIPT_TRAILER, agentCoauthor, agentName, AGENT_TRAILER, signReceipt, chainEntry, argumentsHash, parseReceiptLog, ENGINE_VERSION,
  blockDecision, lastModelOf, modelDecision, validApprovals, transcriptUsage,
  type HookDecision, type HookInput, type RepoRules, type SkillInfo
} from "@saktum/testkit-core";
import { findRules, appendReceiptLocked, receiptFileFor, expandLogs } from "./v021cmd.js";
import { readStdin, loadRules, decideHook, writeHookReceipt, writeUsageReceipt, runClaudeCodeHook, runCursorHook, runGenericHook, blocksFile, modelApprovalsFile, type HookOptions, type Decided } from "./hooks.js";
const SCRIPT_EXT = /\.(py|sh|bash|zsh|js|mjs|cjs|ts|ps1|rb|bat|cmd|pl|php|go)$/i;
export { loadRules, decideHook, writeHookReceipt, writeUsageReceipt, runClaudeCodeHook, runCursorHook, runGenericHook, blocksFile, modelApprovalsFile, type HookOptions, type Decided };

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
    .action(async (o: HookOptions) => { h.setExit(0); await runCursorHook(o); });

  hook.command("generic")
    .description("A hook for any agent or wrapper: JSON on stdin ({\"command\":\"...\"} or {\"tool\":\"...\",\"input\":{...}}), a decision as JSON on stdout; exit 2 when denied")
    .option("--rules <file>", "rules file (default: found from the folder)")
    .option("--org-rules <file>", "organisation baseline rules (or SAKTUM_ORG_RULES)")
    .option("--detector <command>", "a command that flags risky actions; can only tighten")
    .option("--agent <name>", "agent name recorded in receipts", "agent")
    .action(async (o: HookOptions & { agent: string }) => { h.setExit(await runGenericHook(o)); });

  hook.command("git")
    .description("Git hooks (pre-push, pre-commit): refuse force pushes to protected branches and commits that add credentials, whichever agent or person runs git (exit 3 when a rule blocks)")
    .argument("<name>", "pre-push, pre-commit or commit-msg")
    .argument("[file]", "commit-msg: the message file git passes")
    .option("--org-rules <file>", "organisation baseline rules (or SAKTUM_ORG_RULES)")
    .action(async (name: string, file: string | undefined, o: HookOptions) => {
      const loaded = loadRules(process.cwd(), o);
      if (!loaded) { h.setExit(0); return; }
      if (name === "commit-msg") { await commitMsgHook(loaded, file); h.setExit(0); return; }
      const git = (args: string[]) => spawnSync("git", args, { encoding: "utf8", cwd: loaded.root, maxBuffer: 50_000_000 });
      let d: HookDecision;
      if (name === "pre-push") {
        const lines = parsePushLines(await readStdin(10_000));
        d = gitPrePush(lines, loaded.rules, (a, b) => { const r = git(["merge-base", "--is-ancestor", a, b]); return r.status === 0 || r.status === 128; /* unknown object: let git itself decide */ });
      } else if (name === "pre-commit") {
        const diff = git(["diff", "--cached", "-U0", "--no-color", "--no-ext-diff"]).stdout ?? "";
        const r = gitPreCommit(diff, loaded.rules); d = r.decision;
        if (r.hits.length) process.stderr.write(r.hits.map((x) => `  ${x.file}: ${x.kind}`).join("\n") + "\n");
      } else throw new Error("Use pre-push, pre-commit or commit-msg.");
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

/* ------------------------------------------------------------------ commit receipts (v0.24) ---------------------- */
/** The diff fingerprint git gives a change (stable across a rebase that leaves the diff alone); "empty" for no change. */
export function patchIdOf(diff: string, cwd: string): string {
  if (!diff.trim()) return "empty";
  const r = spawnSync("git", ["patch-id", "--stable"], { cwd, input: diff, encoding: "utf8", maxBuffer: 200_000_000 });
  return (r.stdout ?? "").trim().split(/\s+/)[0] || "empty";
}
export const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-renames", "--full-index", "--binary"];
/** commit-msg: sign the staged diff's fingerprint, add the Saktum-Receipt trailer and record a receipt. Never blocks. */
async function commitMsgHook(loaded: { root: string; rules: { receipts?: string } }, file: string | undefined): Promise<void> {
  try {
    if (!file) throw new Error("git did not pass the message file");
    const git = (args: string[]) => spawnSync("git", args, { encoding: "utf8", cwd: loaded.root, maxBuffer: 200_000_000 });
    const patchId = patchIdOf(git(["diff", "--cached", ...DIFF_FLAGS]).stdout ?? "", loaded.root);
    const key = loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined);
    const at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const trailer = receiptTrailer(patchId, at, key.kid, (d) => key.signer ? key.signer(d) : edSign(null, d, key.privateKey));
    const r = git(["interpret-trailers", "--in-place", "--if-exists", "replace", "--trailer", `${RECEIPT_TRAILER}: ${trailer}`, resolve(file)]);
    if (r.status !== 0) throw new Error((r.stderr || "git interpret-trailers failed").trim());
    // v0.27: a plain label when an agent made the commit (named as co-author, or Claude Code's own environment)
    const msg = readFileSync(resolve(file), "utf8"); const co = agentCoauthor(msg);
    const who = co ? agentName(co) : process.env.CLAUDECODE === "1" ? "Claude Code" : undefined;
    if (who && !/^made-with-agent:/im.test(msg)) git(["interpret-trailers", "--in-place", "--if-exists", "addIfDifferent", "--trailer", `${AGENT_TRAILER}: ${who}`, resolve(file)]);
    if (loaded.rules.receipts && process.env.SAKTUM_HOOK_TEST !== "1") {
      const { randomUUID } = await import("node:crypto");
      appendReceiptLocked(receiptFileFor(loaded.root, loaded.rules.receipts, "git"), (prev) => chainEntry(prev, signReceipt({ receiptFormat: "0.1",
        envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "agent-tool", operation: "Commit", tool: "git.commit", caller: { agent: key.kid }, target: { service: "git" },
          argumentsHash: argumentsHash({ patchId }), timestamp: at, context: { patchId } },
        outcome: "allow", reason: "commit signed (Saktum-Receipt trailer)", issuedAt: at }, key), { status: "ok", flags: ["commit"] }));
    }
  } catch (e) { process.stderr.write(`Saktum commit-msg hook: no receipt added (${sanitizeText((e as Error).message, 160)}). Not blocking.\n`); }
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
  for (const name of ["pre-push", "pre-commit", "commit-msg"] as const) {
    const f = join(hooksDir, name);
    if (existsSync(f) && !readFileSync(f, "utf8").includes("saktum")) { skipped.push(name); continue; }
    writeFileSync(f, gitHookScript(name, saktum)); try { chmodSync(f, 0o755); } catch { /* Windows */ }
    installed.push(name);
  }
  return { installed, skipped };
}
