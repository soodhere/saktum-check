// v0.21 commands: exposure, rules, hook, receipts pr-summary and bundle, request, evidence --grc (in main.ts).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve, basename } from "node:path";
import { homedir, hostname } from "node:os";
import type { Command } from "commander";
import { loadOrCreateKey, signDocument, verifyDocument } from "@saktum/sign";
import {
  assessExposure, mergeExposure, exposureContribution, contributionUrl, exposureLocations, configLocations, parseClientConfig, parseRepoRules,
  withClaudeCodeHook, DEFAULT_RULES_YAML, workSummary, workSummaryMarkdown, maintainerRequest, renderFix, sanitizeText, parseReceiptLog,
  ENGINE_VERSION, type ExposureReport, type ReceiptLogEntry, type RepoRules, type HookInput
} from "@saktum/testkit-core";
import { renderExposure } from "@saktum/report";
import type { ToolDef } from "@saktum/transports";

const collect = (v: string, acc: string[]) => [...acc, v];
/** Receipt logs from files and folders (a folder means every .jsonl in it, oldest name first). */
export function expandLogs(paths: string[]): string[] {
  return paths.flatMap((p) => (existsSync(p) && statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(p, f)) : [p]));
}
/** Where a hook writes: a folder (ends with / or exists as one) holds one log per agent session, so branches never share a chain. */
export function receiptFileFor(root: string, receipts: string, session?: string): string {
  const target = resolve(root, receipts);
  const isDir = /[\\/]$/.test(receipts) || (existsSync(target) && statSync(target).isDirectory());
  if (!isDir) return target;
  const id = (session ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "no-session";
  return join(target, `session-${id}.jsonl`);
}
/** Is an installed saktum on PATH, and which version? */
function installedSaktum(): string | undefined {
  try { const r = spawnSync("saktum", ["--version"], { encoding: "utf8", timeout: 15_000, shell: process.platform === "win32" }); const v = (r.stdout ?? "").trim(); return r.status === 0 && /^\d+\.\d+\.\d+/.test(v) ? v : undefined; } catch { return undefined; }
}
const RULES_PATH = join(".saktum", "agents.yml");

/** Find .saktum/agents.yml: the project folder Claude Code names, then the working folder and its parents. */
export function findRules(start: string): { root: string; file: string } | undefined {
  const fromEnv = process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv && existsSync(join(fromEnv, RULES_PATH))) return { root: fromEnv, file: join(fromEnv, RULES_PATH) };
  let d = resolve(start);
  for (let i = 0; i < 40; i++) { if (existsSync(join(d, RULES_PATH))) return { root: d, file: join(d, RULES_PATH) }; const up = dirname(d); if (up === d) break; d = up; }
  return undefined;
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Append one signed, chained receipt under a lock (several agent sessions can write the same log). */
export function appendReceiptLocked(file: string, make: (prev: ReceiptLogEntry | undefined) => ReceiptLogEntry): void {
  mkdirSync(dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 10_000) { rmdirSync(lock); continue; } } catch { /* gone */ }
      if (i > 150) throw new Error("the receipt log is locked by another process");
      sleep(20);
    }
  }
  try {
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const last = text.trimEnd().split("\n").filter(Boolean).pop();
    appendFileSync(file, JSON.stringify(make(last ? (JSON.parse(last) as ReceiptLogEntry) : undefined)) + "\n");
  } finally { try { rmdirSync(lock); } catch { /* best effort */ } }
}

async function readStdin(timeoutMs = 5000): Promise<string> {
  return new Promise((res) => {
    let data = ""; const t = setTimeout(() => res(data), timeoutMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => { data += c; if (data.length > 2_000_000) { clearTimeout(t); res(data); } });
    process.stdin.on("end", () => { clearTimeout(t); res(data); });
    process.stdin.on("error", () => { clearTimeout(t); res(data); });
  });
}

export function registerV021(program: Command, h: { setExit: (n: number) => void; listTarget: (t: string[], env: string[], header: string[]) => Promise<{ tools: ToolDef[]; server?: Record<string, unknown> }> }): void {
  /* ---------------- exposure ---------------- */
  program.command("exposure")
    .description("Free agent exposure assessment: reads agent configuration on this machine (starts nothing, calls nothing) and shows what agents can reach and what nothing governs")
    .option("--config <file>", "an MCP configuration file to include (repeatable); default: every known location", collect, [] as string[])
    .option("--out <file>", "write the result as JSON (merge many machines later with --merge)")
    .option("--html <file>", "write the one-page report for a security lead (print to PDF from a browser)")
    .option("--org <name>", "organisation name for the report")
    .option("--brand <name>", "\"prepared by\" name, for partners running assessments for clients")
    .option("--contact <text>", "contact shown with the brand")
    .option("--machine <label>", "label for this machine (default: the host name)")
    .option("--merge <files...>", "merge JSON results from many machines into one organisation report")
    .option("--anonymise", "replace machine names with numbers in the merged report", false)
    .option("--contribute", "print a link to add this machine's anonymous totals (counts only) to the public State of agent exposure; nothing is sent unless you submit it", false)
    .option("--receipts <folders...>", "with --html: add coding-agent activity from receipt folders or logs (one per repository): actions, blocked, asked, integrity")
    .action(async (o: { config: string[]; out?: string; html?: string; org?: string; brand?: string; contact?: string; machine?: string; merge?: string[]; anonymise: boolean; contribute: boolean; receipts?: string[] }) => {
      const v22 = await import("./v022cmd.js");
      let reports: ExposureReport[];
      if (o.merge?.length) {
        reports = o.merge.map((f) => { const j = JSON.parse(readFileSync(f, "utf8")) as ExposureReport; if (j.exposureFormat !== "0.1") throw new Error(`${f} is not a saktum exposure result.`); return j; });
      } else {
        const home = homedir(), cwd = process.cwd();
        const extra = exposureLocations(home, cwd, process.platform, process.env.APPDATA);
        const mcpFiles = o.config.length ? o.config.map((file) => ({ client: "configuration", file })) : [...configLocations(home, cwd, process.platform, process.env.APPDATA), ...extra.mcp];
        const servers = mcpFiles.filter((l) => existsSync(l.file)).flatMap((l) => { try { return parseClientConfig(readFileSync(l.file, "utf8"), l.client, l.file); } catch { return []; } });
        const settings = o.config.length ? [] : extra.settings.filter((l) => existsSync(l.file)).flatMap((l) => { try { return [{ ...l, json: JSON.parse(readFileSync(l.file, "utf8").replace(/^﻿/, "")) }]; } catch { return []; } });
        const skills = o.config.length ? [] : v22.findSkills(home, cwd);
        reports = [assessExposure({ machine: o.machine ?? hostname(), servers, settings, skills, home })];
        if (o.out) writeFileSync(o.out, JSON.stringify(reports[0], null, 2) + "\n");
      }
      const org = mergeExposure(reports, { anonymise: o.anonymise });
      const word = { high: "HIGH", medium: "MEDIUM", low: "LOW" }[org.level];
      process.stdout.write(`Agent exposure: ${word} (${org.score}/100) across ${org.machines} machine(s), ${org.servers.length} MCP server(s), ${org.governedShare}% governed.\n`);
      if (!org.servers.length && !org.findings.length) process.stdout.write("No agent configuration found in the known locations. Point to one with --config <file>.\n");
      if (org.story && (org.servers.length || org.findings.length)) process.stdout.write(`${sanitizeText(org.story, 400)}\n`);
      for (const a of org.agents ?? []) {
        if ((org.agents ?? []).length > 1) process.stdout.write(`  ${sanitizeText(a.client, 40)}: ${a.exposed} of ${a.total} parts exposed\n`);
        for (const p of a.parts.filter((q) => q.status === "exposed")) process.stdout.write(`    \u2717 ${p.part.toLowerCase()}: ${sanitizeText(p.why, 160)}\n`);
      }
      for (const f of org.findings) process.stdout.write(`\n  [${f.severity}] ${f.title}\n      ${f.meaning}\n      Fix: ${f.fix}\n${f.items.slice(0, 5).map((i) => `        - ${sanitizeText(i, 140)}`).join("\n")}${f.items.length > 5 ? `\n        ... and ${f.items.length - 5} more` : ""}\n`);
      process.stdout.write(`\nPassive: configuration files were read; nothing was started, called or sent. Credential values are never collected.\n`);
      if (o.merge?.length && o.out) writeFileSync(o.out, JSON.stringify(org, null, 2) + "\n");
      if (o.contribute) {
        const totals = reports.map((r) => exposureContribution(r, ENGINE_VERSION));
        process.stdout.write(`\nAnonymous totals you can share (counts only; no names, packages, paths or machines):\n${JSON.stringify(totals[0])}\n` +
          `Open this link, check the text, and submit it to add them to the public State of agent exposure (https://soodhere.github.io/saktum-index/exposure/). Nothing is sent unless you submit:\n${contributionUrl(totals[0]!)}\n`);
        if (totals.length > 1) process.stdout.write(`(One link per machine: run --contribute on each machine rather than on a merged report.)\n`);
      } else process.stdout.write(`Compare with others: saktum exposure --contribute adds anonymous totals to the public State of agent exposure.\n`);
      let activity: { name: string; summary: ReturnType<typeof workSummary> }[] | undefined;
      if (o.receipts?.length) activity = o.receipts.map((p) => ({ name: basename(resolve(p)) === "receipts" ? basename(resolve(p, "..", "..")) : basename(resolve(p)), summary: workSummary(expandLogs([p]).map((f) => ({ name: basename(f), entries: parseReceiptLog(readFileSync(f, "utf8")) }))) }));
      if (o.html) { writeFileSync(o.html, renderExposure(org, { org: o.org, brand: o.brand, contact: o.contact, activity })); process.stdout.write(`Report: ${sanitizeText(o.html)} (open in a browser; print to PDF to share).\n`); }
      else process.stdout.write(`For a one-page report: saktum exposure --html exposure.html${o.merge?.length ? "" : "   For many machines: --out <name>.json on each, then saktum exposure --merge *.json --html org.html"}\n`);
      h.setExit(0);
    });

  /* ---------------- rules ---------------- */
  const rules = program.command("rules").description("Repository rules for coding agents (.saktum/agents.yml): block or ask before dangerous actions, shared by the whole team");
  rules.command("init")
    .description("Add .saktum/agents.yml with safe defaults and wire the Claude Code hook in .claude/settings.json (existing settings kept)")
    .option("--dir <folder>", "the repository", ".")
    .option("--installed", "always call an installed saktum in the hook (fast; everyone needs saktum installed)", false)
    .option("--npx", "always call saktum through npx in the hook (nothing to install; slower, and needs the npm registry)", false)
    .option("--no-hook", "only write the rules file")
    .option("--cursor", "also wire Cursor's hooks (.cursor/hooks.json; beta in Cursor)", false)
    .option("--git-hooks", "also install git pre-push and pre-commit hooks: the backstop for every agent and person", false)
    .option("--no-servers", "do not fill the approved MCP server list from this project's configuration")
    .option("--force", "overwrite an existing rules file", false)
    .action(async (o: { dir: string; installed: boolean; npx: boolean; hook: boolean; cursor: boolean; gitHooks: boolean; servers: boolean; force: boolean }) => {
      const v22 = await import("./v022cmd.js");
      const file = join(o.dir, RULES_PATH);
      mkdirSync(dirname(file), { recursive: true });
      if (existsSync(file) && !o.force) process.stdout.write(`Kept the existing ${sanitizeText(file)} (use --force to replace it).\n`);
      else {
        const servers = o.servers ? v22.projectServers(o.dir) : [];
        const yaml = servers.length ? DEFAULT_RULES_YAML.replace("  approved: []           # empty: no check", `  approved:              # from this project's MCP configuration\n${servers.map((n) => `    - ${JSON.stringify(n)}`).join("\n")}`) : DEFAULT_RULES_YAML;
        writeFileSync(file, yaml); process.stdout.write(`Wrote ${sanitizeText(file)}: blocks force pushes, wiping folders, dropping tables, piping downloads into a shell, edits to CI workflows and reading .env files; asks before pushes, publishes, deploys, deletes and look-alike package installs.${servers.length ? ` Approved MCP servers: ${servers.map((n) => sanitizeText(n, 40)).join(", ")} (tools from any other server ask first).` : ""}\n`);
      }
      const haveSaktum = o.npx ? undefined : installedSaktum();
      const saktumCmd = o.installed || (!o.npx && Boolean(haveSaktum)) ? "saktum" : `npx -y saktum@${ENGINE_VERSION}`;
      if (o.cursor) {
        const cf = join(o.dir, ".cursor", "hooks.json");
        let cur: Record<string, unknown> = {};
        if (existsSync(cf)) { try { cur = JSON.parse(readFileSync(cf, "utf8")) as Record<string, unknown>; } catch { throw new Error(`${cf} is not valid JSON; fix it first.`); } }
        const r = v22.withCursorHook(cur, `${saktumCmd} hook cursor`);
        if (r.changed) { mkdirSync(dirname(cf), { recursive: true }); writeFileSync(cf, JSON.stringify(r.json, null, 2) + "\n"); process.stdout.write(`Added the Cursor hooks to ${sanitizeText(cf)}: shell commands, MCP tools and file reads are checked (Cursor has no hook before a file edit; the git hooks and review cover those).\n`); }
        else process.stdout.write(`${sanitizeText(cf)} already runs the Saktum hook.\n`);
      }
      if (o.gitHooks) {
        try { const g = v22.installGitHooks(o.dir, saktumCmd);
          process.stdout.write(`${g.installed.length ? `Installed git hooks: ${g.installed.join(", ")} (force pushes to protected branches and commits adding credentials are refused for every agent and person).` : ""}${g.skipped.length ? ` Left your existing ${g.skipped.join(" and ")} hook(s) alone: add "${saktumCmd} hook git <name>" to them yourself.` : ""}\n`); }
        catch (e) { process.stdout.write(`Git hooks not installed: ${sanitizeText((e as Error).message, 160)}\n`); }
      }
      if (o.hook) {
        const sf = join(o.dir, ".claude", "settings.json");
        let cur: Record<string, unknown> = {};
        if (existsSync(sf)) { try { cur = JSON.parse(readFileSync(sf, "utf8")) as Record<string, unknown>; } catch { throw new Error(`${sf} is not valid JSON; fix it first, then run rules init again.`); } }
        const have = o.npx ? undefined : installedSaktum();
        const useInstalled = o.installed || (!o.npx && Boolean(have));
        const command = useInstalled ? "saktum hook claude-code" : `npx -y saktum@${ENGINE_VERSION} hook claude-code`;
        process.stdout.write(useInstalled ? `The hook calls your installed saktum${have ? ` (${have})` : ""}: fast, and it works offline. Everyone on the team needs saktum installed (npm install -g saktum).\n`
          : `The hook calls saktum through npx, so nobody has to install anything. It is slower, and if npx cannot run (offline, npm registry down) Claude Code allows the action: check with saktum rules status.\n`);
        const r = withClaudeCodeHook(cur, command);
        if (r.changed) { if (existsSync(sf)) writeFileSync(`${sf}.saktum-backup`, readFileSync(sf)); mkdirSync(dirname(sf), { recursive: true }); writeFileSync(sf, JSON.stringify(r.settings, null, 2) + "\n");
          process.stdout.write(`Added the hook to ${sanitizeText(sf)}${existsSync(`${sf}.saktum-backup`) ? " (backup: settings.json.saktum-backup)" : ""}: Claude Code now checks every action against the rules.\n`); }
        else process.stdout.write(`${sanitizeText(sf)} already runs the Saktum hook.\n`);
      }
      process.stdout.write(`\nNext:\n  1. Check the hook really runs:  saktum rules status\n  2. Try a rule:                  saktum rules check "git push --force origin main"\n  3. Commit:                      git add .saktum/agents.yml .claude/settings.json   (the whole team gets the same rules)\n  4. Receipts: each agent session is signed into its own file in .saktum/receipts/ (unique names, so branches never conflict).\n     Summarise them for a pull request:  saktum receipts pr-summary .saktum/receipts\n     Commit them with the work, or keep them out of git (echo ".saktum/receipts/" >> .gitignore) and attach a bundle: saktum receipts bundle .saktum/receipts\n  5. Show it:  saktum rules badge   (a README badge, and the topic that lists the repository publicly)\n`);
    });
  rules.command("check")
    .description("Show what the rules decide for a shell command, or for any tool call (--tool and --input)")
    .argument("[command...]", "a shell command, as the agent would run it")
    .option("--tool <name>", "tool name (Bash, Write, Edit, Read, mcp__server__tool, ...)", "Bash")
    .option("--input <json>", "the tool's input as JSON (for tools other than Bash)")
    .option("--rules <file>", "rules file (default: .saktum/agents.yml here or above)")
    .option("--org-rules <file>", "organisation baseline rules, merged with the repository's (or SAKTUM_ORG_RULES)")
    .option("--expect <decision>", "deny, ask or none: exit 1 if the decision differs (for testing rules in CI)")
    .action(async (parts: string[], o: { tool: string; input?: string; rules?: string; orgRules?: string; expect?: string }) => {
      const input: HookInput = { tool_name: o.tool, tool_input: o.input ? JSON.parse(o.input) as Record<string, unknown> : { command: parts.join(" ") }, cwd: process.cwd(), hook_event_name: "PreToolUse" };
      const x = await (await import("./v022cmd.js")).decideHook(input, { rules: o.rules, orgRules: o.orgRules });
      if (!x) throw new Error("No .saktum/agents.yml here or in a parent folder. Create one with: saktum rules init");
      if (!x.rules) throw new Error(x.d.reason);
      const r = x.rules, d = x.d;
      const label = { deny: "DENY", ask: "ASK", none: "ALLOW (no rule applies; the agent's own settings decide)" }[d.decision];
      process.stdout.write(`${label}${d.decision === "none" ? "" : `: ${d.reason}${d.rule ? `\n  rule: ${sanitizeText(d.rule, 160)}` : ""}`}${r.mode === "observe" ? "\n  (mode observe: recorded, not enforced)" : ""}${x.flags.includes("osv-unavailable") ? "\n  (vulnerability lookup unavailable: not checked)" : ""}\n`);
      h.setExit(o.expect && o.expect !== d.decision ? 1 : 0);
    });
  rules.command("validate")
    .description("Check the rules file is valid (for CI)")
    .option("--rules <file>", "rules file (default: .saktum/agents.yml here or above)")
    .action((o: { rules?: string }) => {
      const file = o.rules ?? findRules(process.cwd())?.file;
      if (!file) throw new Error("No .saktum/agents.yml here or in a parent folder.");
      try { const r = parseRepoRules(readFileSync(file, "utf8"));
        process.stdout.write(`✓ ${sanitizeText(file)} is valid (${r.mode}): ${r.commands.deny.length} blocked and ${r.commands.ask.length} asked command patterns, ${r.files.protect.length} protected and ${r.files.noRead.length} unreadable path patterns, ${r.tools.deny.length + r.tools.ask.length} tool rules, secrets ${r.secrets}.\n`); h.setExit(0); }
      catch (e) { process.stdout.write(`✗ ${sanitizeText(file)}: ${sanitizeText((e as Error).message, 300)}\n`); h.setExit(1); }
    });

  rules.command("badge")
    .description("Markdown for a README badge showing the repository's coding agents follow Saktum rules, and the topic that lists it publicly")
    .action(() => {
      process.stdout.write(`Add this to your README:\n\n[![Coding agents follow Saktum rules](https://saktum.vercel.app/badges/rules.svg)](https://saktum.vercel.app/repos)\n\n` +
        `Optional: list the repository on the public adoption page by adding the GitHub topic "saktum-rules"\n  (GitHub: About > Topics, or: gh repo edit --add-topic saktum-rules)\n`);
    });
  rules.command("status")
    .description("Prove the rules are enforced: the rules file is valid, Claude Code runs the hook, and the hook blocks a test action")
    .option("--dir <folder>", "the repository", ".")
    .action((o: { dir: string }) => {
      const ok = (b: boolean, msg: string, fix?: string) => { process.stdout.write(`${b ? "\u2713" : "\u2717"} ${msg}${!b && fix ? `\n    Fix: ${fix}` : ""}\n`); return b; };
      const root = resolve(o.dir); const file = join(root, RULES_PATH);
      let good = ok(existsSync(file), `rules file ${RULES_PATH}`, "saktum rules init");
      let r: RepoRules | undefined;
      if (good) { try { r = parseRepoRules(readFileSync(file, "utf8")); ok(true, `rules are valid (mode ${r.mode}${r.mode === "observe" ? ": records, never blocks" : ""})`); } catch (e) { good = ok(false, `rules are invalid: ${sanitizeText((e as Error).message, 200)}`, "saktum rules validate"); } }
      const sf = join(root, ".claude", "settings.json"), lf = join(root, ".claude", "settings.local.json");
      const cmds: string[] = [];
      for (const f of [sf, lf]) if (existsSync(f)) { try { const j = JSON.parse(readFileSync(f, "utf8")) as { hooks?: Record<string, { hooks?: { command?: string }[] }[]> };
        for (const g of j.hooks?.PreToolUse ?? []) for (const x of g.hooks ?? []) if (x.command?.includes("hook claude-code")) cmds.push(x.command); } catch { /* reported below */ } }
      good = ok(cmds.length > 0, "Claude Code is set to run the Saktum hook before each action", "saktum rules init") && good;
      if (cmds.length && r) {
        const t0 = Date.now();
        const test = spawnSync(cmds[0]!, { shell: true, cwd: root, input: JSON.stringify({ session_id: "saktum-status", cwd: root, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git push --force origin saktum-status-test" } }),
          encoding: "utf8", timeout: 60_000, env: { ...process.env, CLAUDE_PROJECT_DIR: root, SAKTUM_HOOK_TEST: "1" } });
        const ms = Date.now() - t0;
        let decision = "";
        try { decision = (JSON.parse((test.stdout ?? "").trim() || "{}") as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision ?? ""; } catch { /* not JSON */ }
        const expected = r.mode === "observe" ? "" : "deny";
        const worked = test.status === 0 && decision === expected && (expected !== "" || (test.stdout ?? "").trim() === "");
        good = ok(worked, worked ? `the hook ran and ${expected ? "blocked a test force push" : "recorded a test force push (observe mode)"} in ${ms} ms` : `the hook did not answer as expected (exit ${test.status ?? "none"}${test.error ? `, ${test.error.message}` : ""}). Claude Code ALLOWS actions when the hook fails`,
          cmds[0]!.startsWith("npx") ? "install saktum (npm install -g saktum) and run saktum rules init --installed --force, or check that npx can reach the npm registry" : "check that saktum is installed and on PATH (saktum --version)") && good;
        if (worked && ms > 1500) process.stdout.write(`  Note: ${ms} ms per action is slow; an installed saktum answers in about 0.2 s (saktum rules init --installed).\n`);
      }
      const cursorFile = join(root, ".cursor", "hooks.json");
      if (existsSync(cursorFile)) ok(readFileSync(cursorFile, "utf8").includes("hook cursor"), "Cursor is set to run the Saktum hook (beta)", "saktum rules init --cursor");
      const gp = spawnSync("git", ["rev-parse", "--git-path", "hooks"], { cwd: root, encoding: "utf8" });
      if (gp.status === 0) { const hd = resolve(root, (gp.stdout ?? "").trim()); const has = ["pre-push", "pre-commit"].filter((n) => existsSync(join(hd, n)) && readFileSync(join(hd, n), "utf8").includes("saktum"));
        process.stdout.write(`${has.length === 2 ? "\u2713" : "\u2022"} git hooks: ${has.length ? has.join(", ") : "not installed (optional backstop: saktum rules init --git-hooks)"}\n`); }
      process.stdout.write(good ? "Rules are enforced.\n" : "Rules are NOT enforced yet.\n");
      h.setExit(good ? 0 : 1);
    });

  /* ---------------- hook ---------------- */
  program.command("hook").description("Agent hooks (called by the agent, not by people)").command("claude-code")
    .description("Claude Code hook: before an action (PreToolUse) checks it against .saktum/agents.yml (and organisation rules) and answers deny or ask; after it (PostToolUse) records that it ran. Signs a receipt for each")
    .option("--rules <file>", "rules file (default: found from the project folder)")
    .option("--org-rules <file>", "organisation baseline rules, merged with the repository's (or SAKTUM_ORG_RULES)")
    .option("--detector <command>", "a command that flags risky actions (JSON in, {\"flag\":...} out); can only tighten")
    .action(async (o: { rules?: string; orgRules?: string; detector?: string }) => {
      h.setExit(0);
      await (await import("./v022cmd.js")).runClaudeCodeHook(o);
    });

  /* ---------------- receipts pr-summary and bundle ---------------- */
  const receipts = program.commands.find((c) => c.name() === "receipts")!;
  const loadLogs = (files: string[]): { logs: { name: string; entries: ReceiptLogEntry[] }[]; bundleOk: boolean | undefined } => {
    let bundleOk: boolean | undefined;
    const logs = expandLogs(files).flatMap((f) => {
      const text = readFileSync(f, "utf8");
      if (f.endsWith(".json")) {
        const b = JSON.parse(text) as { bundleFormat?: string; logs?: { name: string; entries: ReceiptLogEntry[] }[] };
        if (b.bundleFormat !== "0.1" || !Array.isArray(b.logs)) throw new Error(`${f} is not a Saktum work bundle.`);
        const v = verifyDocument(b as never); bundleOk = (bundleOk ?? true) && v.valid;
        return b.logs.map((l) => ({ name: `${basename(f)}:${l.name}`, entries: l.entries }));
      }
      return [{ name: basename(f), entries: parseReceiptLog(text) }];
    });
    return { logs, bundleOk };
  };
  receipts.command("pr-summary")
    .description("A verified summary of an agent's work for a pull request or CI job summary (Markdown): actions, blocked, asked, integrity")
    .argument("<files...>", "receipt logs (.jsonl), folders of them (.saktum/receipts), or work bundles (.json)")
    .option("--trust <file>", "trusted keys (JSON: { \"keys\": [\"did:key:...\"] })")
    .option("--since <time>", "only actions at or after this time (ISO 8601); integrity is still checked on the whole log")
    .option("--out <file>", "also write the Markdown here")
    .option("--strict", "exit 1 unless every log verifies", false)
    .action((files: string[], o: { trust?: string; since?: string; out?: string; strict: boolean }) => {
      const { logs, bundleOk } = loadLogs(files);
      const trust = o.trust ? (JSON.parse(readFileSync(o.trust, "utf8")) as { keys: string[] }) : undefined;
      const s = workSummary(logs, trust);
      if (o.since) { const cut = new Date(o.since).toISOString(); const inWindow = logs.map((l) => ({ ...l, entries: l.entries.filter((e) => e.receipt.issuedAt >= cut) }));
        const w = workSummary(inWindow, trust); Object.assign(s, { calls: w.calls, blocked: w.blocked, asked: w.asked, askedThenRan: w.askedThenRan, tools: w.tools, blockedActions: w.blockedActions, from: w.from, to: w.to }); }
      if (!logs.length) throw new Error("No receipt logs found (expected .jsonl files, a folder of them, or a work bundle).");
      if (bundleOk === false) s.logs.unshift({ name: "bundle signature", outcome: "TAMPERED", calls: 0, errors: ["the bundle's signature does not match its contents"] });
      const md = workSummaryMarkdown(s);
      process.stdout.write(md);
      if (o.out) writeFileSync(o.out, md);
      const bad = s.logs.some((l) => l.outcome === "TAMPERED");
      h.setExit(o.strict && bad ? 1 : 0);
    });
  receipts.command("bundle")
    .description("Put receipt logs into one signed work bundle to attach to a pull request or hand to a reviewer")
    .argument("<logs...>", "receipt logs (.jsonl) or folders of them")
    .option("--key <spec>", "signing key (default: your Saktum key)")
    .option("--out <file>", "bundle file", "saktum-work.json")
    .action((files: string[], o: { key?: string; out: string }) => {
      const logs = expandLogs(files).map((f) => ({ name: basename(f), entries: parseReceiptLog(readFileSync(f, "utf8")) }));
      if (!logs.length) throw new Error("No receipt logs found.");
      const b = signDocument({ bundleFormat: "0.1", createdAt: new Date().toISOString(), logs }, loadOrCreateKey(o.key));
      writeFileSync(o.out, JSON.stringify(b) + "\n");
      process.stdout.write(`Wrote ${sanitizeText(o.out)}: ${logs.reduce((n, l) => n + l.entries.length, 0)} receipts from ${logs.length} log(s), signed by ${b.signature.kid}. Check it with: saktum receipts pr-summary ${sanitizeText(o.out)}\n`);
    });

  /* ---------------- request ---------------- */
  program.command("request").passThroughOptions()
    .description("Write a polite issue for a server's maintainers with the exact fixes agents need (prints it; Saktum never posts anything)")
    .argument("<target...>", "https://host/mcp  or  -- <command that starts the server>")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .option("--name <name>", "the server's name in the text")
    .option("--format <ts|py|json>", "code style for the suggested annotations", "ts")
    .option("--out <file>", "write the issue as Markdown")
    .action(async (parts: string[], o: { env: string[]; header: string[]; name?: string; format: "ts" | "py" | "json"; out?: string }) => {
      const { tools, server } = await h.listTarget(parts, o.env, o.header);
      const name = o.name ?? String(server?.name ?? parts.filter((p) => p !== "--").slice(-1)[0] ?? "this server");
      const r = maintainerRequest(name, tools as ToolDef[], renderFix(tools as ToolDef[], o.format));
      const md = `# ${r.title}\n\n${r.body}`;
      process.stdout.write(md);
      if (o.out) writeFileSync(o.out, md);
      process.stderr.write(r.worthAsking ? `\nRead it, adjust it, and post it yourself if it helps. Saktum does not post anything.\n` : `\nNothing worth asking: the tools already declare what they do.\n`);
    });
}
