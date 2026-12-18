// v0.25 commands: wrapped (a year in review of what coding agents did), the agent files check, and the shared reader of
// coding-agent history that replay and wrapped both use (Claude Code and Codex). Everything is local; nothing is sent.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import type { Command } from "commander";
import {
  parseClaudeTranscript, parseCodexSession, parseRepoRules, sanitizeText, buildWrapped, mergeWrapped, wrappedText, wrappedSvg, wrappedHtml, wrappedShareText,
  checkAgentFiles, agentFilesText, agentFileKind, DEFAULT_RULES_YAML, type ReplayAction, type ReplayUsage
} from "@saktum/testkit-core";
import { loadRules } from "./hooks.js";

export interface HistoryOptions { since: number; until?: number; transcripts?: string; codexSessions?: string; agent?: string; progress?: boolean }
export interface History { actions: ReplayAction[]; usage: ReplayUsage[]; read: { agent: string; dir: string; files: number }[]; missing: { agent: string; dir: string }[] }

function jsonlFiles(dir: string, since: number, max = 20_000): string[] {
  const out: string[] = [];
  const walk = (d: string, depth: number) => { if (depth > 5 || out.length >= max) return; let list; try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const n of list) { const f = join(d, n.name); if (n.isDirectory()) walk(f, depth + 1); else if (n.name.endsWith(".jsonl")) { try { if (statSync(f).mtimeMs >= since) out.push(f); } catch { /* gone */ } } } };
  walk(dir, 0); return out;
}
/** Read Claude Code and Codex history from their default folders (or the given ones). Unreadable files are skipped. */
export function collectHistory(o: HistoryOptions): History {
  const want = (a: string) => !o.agent || o.agent === "all" || o.agent === a;
  if (o.agent && !["all", "claude-code", "codex"].includes(o.agent)) throw new Error("--agent must be claude-code, codex or all.");
  const h: History = { actions: [], usage: [], read: [], missing: [] }; const seen = new Set<string>();
  if (want("claude-code")) {
    const dir = resolve(o.transcripts ?? join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects"));
    if (!existsSync(dir)) h.missing.push({ agent: "Claude Code", dir }); else {
      const files = jsonlFiles(dir, o.since); h.read.push({ agent: "Claude Code", dir, files: files.length });
      if (o.progress && files.length > 50) process.stderr.write(`Reading ${files.length.toLocaleString("en-US")} Claude Code sessions on this machine...\n`);
      for (const f of files) { try { const r = parseClaudeTranscript(readFileSync(f, "utf8"), { since: o.since, until: o.until, seen }); h.actions.push(...r.actions); h.usage.push(...r.usage); } catch { /* unreadable */ } }
    }
  }
  if (want("codex")) {
    const dir = resolve(o.codexSessions ?? join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "sessions"));
    if (!existsSync(dir)) h.missing.push({ agent: "Codex", dir }); else {
      const files = jsonlFiles(dir, o.since); h.read.push({ agent: "Codex", dir, files: files.length });
      if (o.progress && files.length > 50) process.stderr.write(`Reading ${files.length.toLocaleString("en-US")} Codex sessions on this machine...\n`);
      for (const f of files) { try { const r = parseCodexSession(readFileSync(f, "utf8"), { since: o.since, until: o.until, seen, file: f }); h.actions.push(...r.actions); h.usage.push(...r.usage); } catch { /* unreadable */ } }
    }
  }
  h.actions.sort((a, b) => a.at.localeCompare(b.at));
  return h;
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", ".next", "vendor", "target", ".venv", "venv", "__pycache__", "coverage"]);
/** Agent files under a folder (and the user-level ones when --user is set), at most 2,000 files of 1 MB each. */
export function readAgentFiles(root: string, o: { user?: boolean } = {}): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const take = (abs: string, rel: string) => { try { const s = statSync(abs); if (s.size <= 1_048_576) out.push({ path: rel, text: readFileSync(abs, "utf8") }); } catch { /* unreadable */ } };
  const walk = (d: string, depth: number) => { if (depth > 7 || out.length >= 2000) return; let list; try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const n of list) { const abs = join(d, n.name); const rel = relative(root, abs).replace(/\\/g, "/");
      if (n.isDirectory()) { if (!SKIP_DIRS.has(n.name)) walk(abs, depth + 1); } else if (n.isFile() && agentFileKind(rel)) take(abs, rel); } };
  walk(root, 0);
  if (o.user) { const home = homedir(); for (const sub of [".claude", ".codex", ".cursor", ".gemini"]) { const d = join(home, sub); if (!existsSync(d)) continue;
    const walkU = (dd: string, depth: number) => { if (depth > 5) return; let list; try { list = readdirSync(dd, { withFileTypes: true }); } catch { return; }
      for (const n of list) { const abs = join(dd, n.name); const rel = `~/${relative(home, abs).replace(/\\/g, "/")}`;
        if (n.isDirectory()) { if (!["projects", "sessions", "statsig", "todos", "shell-snapshots", "logs", "cache", "ide", "plugins"].includes(n.name)) walkU(abs, depth + 1); }
        else if (n.isFile() && agentFileKind(rel.slice(2))) take(abs, rel); } };
    walkU(d, 0); } }
  return out;
}

/** Text from a file saved as UTF-8 or UTF-16 (Windows PowerShell's `>` writes UTF-16), without a byte-order mark. */
export function readText(file: string): string {
  const b = readFileSync(file);
  const s = b[0] === 0xff && b[1] === 0xfe ? b.subarray(2).toString("utf16le") : b[0] === 0xfe && b[1] === 0xff ? Buffer.from(b.subarray(2)).swap16().toString("utf16le") : b.toString("utf8");
  return s.replace(/^\uFEFF/, "");
}

/** Open a local file in the default browser; quietly does nothing where that is not possible (a server, CI). */
export function openInBrowser(file: string): void {
  try {
    const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", file]] : process.platform === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
    const c = spawn(cmd as string, args as string[], { detached: true, stdio: "ignore", windowsHide: true }); c.on("error", () => undefined); c.unref();
  } catch { /* no browser here */ }
}

export function registerV025(program: Command, h: { setExit: (n: number) => void }): void {
  program.command("wrapped").description("Your coding agent's year in review (v0.25): a card and share text made from Claude Code and Codex history; counts only, nothing uploaded")
    .option("--year <yyyy>", "the year to review (default: this year)").option("--days <n>", "the last n days instead of a calendar year")
    .option("--agent <name>", "claude-code, codex or all", "all").option("--rules <file>", "rules to replay against (default: this repository's, else Saktum's defaults)")
    .option("--transcripts <dir>", "Claude Code history (default: ~/.claude/projects)").option("--codex-sessions <dir>", "Codex history (default: ~/.codex/sessions)")
    .option("--out <dir>", "where to write the card and page", ".").option("--no-files", "print only; write no files").option("--json", "the counts as JSON", false)
    .option("--merge <files...>", "a team card from several people's saktum wrapped --json files (counts only)")
    .option("--open", "open the card in your browser when it is written (v0.26)", false)
    .action((o: { year?: string; days?: string; agent: string; rules?: string; transcripts?: string; codexSessions?: string; out: string; files: boolean; json: boolean; merge?: string[]; open: boolean }) => {
      const write = (w: ReturnType<typeof buildWrapped>, stemBase: string) => {
        if (o.json) { process.stdout.write(JSON.stringify(w, null, 2) + "\n"); return; }
        process.stdout.write(wrappedText(w));
        if (!w.actions) return;
        process.stdout.write(`\nShare text (counts only; edit before posting):\n  ${wrappedShareText(w)}\n`);
        if (o.files) {
          const dir = resolve(o.out); const stem = `${stemBase}-${w.title.replace(/\s+/g, "-")}`;
          writeFileSync(join(dir, `${stem}.svg`), wrappedSvg(w)); writeFileSync(join(dir, `${stem}.html`), wrappedHtml(w));
          process.stdout.write(`\nCard: ${sanitizeText(join(dir, `${stem}.html`), 200)} (open it to download a PNG or copy the text)\n`);
          if (o.open) openInBrowser(join(dir, `${stem}.html`));
        }
      };
      if (o.merge?.length) {
        const reports = o.merge.map((f) => { try { return JSON.parse(readText(f)); } catch { throw new Error(`${sanitizeText(f, 120)} is not a wrapped JSON file (make one with: npx saktum wrapped --json > me.json).`); } });
        write(mergeWrapped(reports), "saktum-team-wrapped");
        if (!o.json) process.stdout.write("Made from the counts in those files only. Next, for the team: docs/TEAM-ASSESSMENT.md\n");
        return;
      }
      const now = new Date(); let since: number, until: number, title: string;
      if (o.days) { const d = Number(o.days); if (!(d > 0)) throw new Error("--days must be a positive number."); since = now.getTime() - d * 86_400_000; until = now.getTime(); title = `last ${d} days`; }
      else { const y = o.year ? Number(o.year) : now.getFullYear(); if (!(y >= 2023 && y <= 2100)) throw new Error("--year must be a year, for example 2026.");
        since = new Date(y, 0, 1).getTime(); until = Math.min(new Date(y + 1, 0, 1).getTime(), now.getTime()); title = String(y); }
      const hist = collectHistory({ since, until, transcripts: o.transcripts, codexSessions: o.codexSessions, agent: o.agent, progress: !o.json });
      const loaded = loadRules(process.cwd(), o.rules ? { rules: o.rules } : {});
      const rules = loaded?.rules ?? parseRepoRules(DEFAULT_RULES_YAML);
      const w = buildWrapped(hist.actions, hist.usage, rules, { from: new Date(since).toISOString(), to: new Date(until).toISOString(), title, rulesName: loaded ? "this repository's rules" : "Saktum's default rules", tzOffsetMinutes: now.getTimezoneOffset() });
      write(w, "saktum-wrapped");
      if (o.json) return;
      if (!w.actions) { for (const m of hist.missing) process.stdout.write(`  (no ${m.agent} history in ${sanitizeText(m.dir, 160)})\n`); return; }
      process.stdout.write("Nothing left this machine. For a team card: everyone runs npx saktum wrapped --json > name.json, then npx saktum wrapped --merge *.json\nNext, in a repository: npx saktum rules init --git-hooks\n");
    });

  program.command("check-agent-files").description("Check a repository's agent files (CLAUDE.md, AGENTS.md, Cursor and Copilot rules, agent settings hooks, skills) for hidden instructions, invisible text, download-and-run, secrets and disabled prompts (also: saktum check --agent-files [dir])")
    .argument("[dir]", "the repository", ".").option("--user", "also check your user-level agent files (~/.claude, ~/.codex, ~/.cursor, ~/.gemini)", false)
    .option("--json", "JSON", false).option("--fail-on <level>", "exit 1 on a finding of this severity or worse: high, medium or low; or a grade A-F")
    .action((dir: string, o: { user: boolean; json: boolean; failOn?: string }) => {
      const root = resolve(dir); if (!existsSync(root) || !statSync(root).isDirectory()) { process.stdout.write(`${sanitizeText(dir, 120)} is not a folder.\n`); h.setExit(1); return; }
      const r = checkAgentFiles(readAgentFiles(root, { user: o.user }));
      process.stdout.write(o.json ? JSON.stringify(r, null, 2) + "\n" : agentFilesText(r));
      if (o.failOn) {
        const f = o.failOn.toLowerCase(); const rank = { high: 0, medium: 1, low: 2 } as Record<string, number>;
        const bad = f in rank ? r.findings.some((x) => rank[x.severity]! <= rank[f]!) : /^[a-f]$/.test(f) ? "ABCDEF".indexOf(r.grade) >= "ABCDEF".indexOf(f.toUpperCase()) : (() => { throw new Error("--fail-on must be high, medium, low or a grade A-F."); })();
        if (bad) h.setExit(1);
      }
    });
}
