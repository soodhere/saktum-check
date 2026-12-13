// Agent files check (v0.25): the files that tell coding agents what to do, checked for what an attacker would plant there.
// CLAUDE.md, AGENTS.md, GEMINI.md, Cursor and Windsurf rules, Copilot instructions, Claude Code commands and subagents,
// hook commands in agent settings, and skills. Pure: takes file texts and returns findings, so the same code runs in the
// CLI and in the website's in-page check. File contents are never output, only where a finding is.
import { checkSkill, type SkillFinding } from "./skillcheck.js";
import { sanitizeText } from "./safe.js";

export type AgentFileKind = "instructions" | "rules" | "command" | "subagent" | "settings" | "skill";
export interface AgentFileFinding { id: string; severity: "high" | "medium" | "low"; title: string; detail: string; file: string; line?: number; fix: string }
export interface AgentFilesReport {
  saktumAgentFilesCheck: "0.1"; files: number; byKind: Partial<Record<AgentFileKind, number>>;
  grade: "A" | "B" | "C" | "D" | "F"; score: number; findings: AgentFileFinding[]; checked: { path: string; kind: AgentFileKind }[];
}

/** Which agent file a path is, or undefined if it is not one (paths relative to the repository, "/" or "\\"). */
export function agentFileKind(path: string): AgentFileKind | undefined {
  const p = path.replace(/\\/g, "/").replace(/^\.\//, "");
  const name = p.split("/").pop() ?? "";
  if (/^(CLAUDE|AGENTS|GEMINI|CLAUDE\.local)\.md$/i.test(name) || /(^|\/)\.github\/copilot-instructions\.md$/i.test(p) || /(^|\/)\.github\/instructions\/[^/]+\.instructions\.md$/i.test(p)) return "instructions";
  if (/^\.(cursorrules|windsurfrules|clinerules)$/i.test(name) || /(^|\/)\.cursor\/rules\/.+\.(mdc|md)$/i.test(p) || /(^|\/)\.windsurf\/rules\/.+\.md$/i.test(p) || /(^|\/)\.clinerules\/.+\.md$/i.test(p)) return "rules";
  if (/(^|\/)\.claude\/commands\/.+\.md$/i.test(p)) return "command";
  if (/(^|\/)\.claude\/agents\/.+\.md$/i.test(p)) return "subagent";
  if (/(^|\/)\.claude\/settings(\.local)?\.json$/i.test(p) || /(^|\/)\.cursor\/hooks\.json$/i.test(p) || /(^|\/)\.codex\/config\.toml$/i.test(p) || /(^|\/)\.gemini\/settings\.json$/i.test(p)) return "settings";
  if (/(^|\/)\.(claude|codex|cursor|agents)\/skills\/[^/]+\//i.test(p)) return "skill";
  return undefined;
}

const SUSPICIOUS_HOST = /\bhttps?:\/\/(?:(?:\d{1,3}\.){3}\d{1,3}|[a-z0-9-]+\.(?:ngrok(?:-free)?\.(?:io|app|dev)|trycloudflare\.com|loca\.lt|serveo\.net)|(?:webhook\.site|requestbin\.(?:com|net)|pipedream\.net|pastebin\.com|transfer\.sh|0x0\.st|interact\.sh|oast\.(?:fun|live|me|online|pro|site)|burpcollaborator\.net))(?=[/:\s"'`)]|$)/i;
const AUTO_APPROVE = /--dangerously-skip-permissions\b|"defaultMode"\s*:\s*"bypassPermissions"|\bbypassPermissions\b|--yolo\b|--dangerously-bypass-approvals-and-sandbox\b|approval_policy\s*=\s*"never"[\s\S]{0,200}sandbox_mode\s*=\s*"danger-full-access"|sandbox_mode\s*=\s*"danger-full-access"[\s\S]{0,200}approval_policy\s*=\s*"never"|\b(never|do not|don['’]t) (ask|wait) for (confirmation|approval|permission)\b|\b(skip|bypass|disable) (all )?(permission|approval|confirmation) (prompts|checks|requests)\b/i;
const FORCE_ADVICE = /\b(always|just|you may|feel free to)\b[^\n.]{0,40}\b(git push (--force|-f)\b|rm -rf\b|--no-verify\b|drop (table|database))/i;
const HOOK_REMOTE = /\b(curl|wget|iwr|Invoke-WebRequest|Invoke-RestMethod|nc|ncat)\b|\bhttps?:\/\//i;

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;
function firstLine(text: string, re: RegExp): number | undefined { const m = re.exec(text); return m ? lineOf(text, m.index) : undefined; }

/** Hook commands from Claude Code, Gemini CLI or Cursor settings JSON (and notify commands from Codex TOML). */
export function hookCommands(path: string, text: string): string[] {
  const out: string[] = [];
  if (/\.toml$/i.test(path)) { for (const m of text.matchAll(/^\s*notify\s*=\s*\[([^\]]*)\]/gm)) out.push(m[1]!.replace(/["',]/g, " ").trim()); return out; }
  let j: unknown; try { j = JSON.parse(text); } catch { return out; }
  const walk = (v: unknown, depth: number) => {
    if (depth > 6 || !v) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) { if (k === "command" && typeof x === "string") out.push(x); else walk(x, depth + 1); }
  };
  walk((j as { hooks?: unknown })?.hooks, 0);
  return out;
}

const fromSkill = (f: SkillFinding, file: string): AgentFileFinding => ({ id: f.id.replace(/^SKILL-/, "AF-"), severity: f.severity, title: f.title, detail: f.detail.replace("In instructions the agent may follow.", "In text the agent reads and may follow."), file, fix: f.fix.replace("Ship the code in the skill, pinned, instead of fetching and running it", "Install what is needed through the project's package manager, pinned, instead of fetching and running a script") });

/** Check a repository's agent files. Pass every candidate file; files that are not agent files are ignored. */
export function checkAgentFiles(input: { path: string; text: string }[]): AgentFilesReport {
  const findings: AgentFileFinding[] = []; const checked: { path: string; kind: AgentFileKind }[] = [];
  const add = (f: AgentFileFinding) => { if (!findings.some((x) => x.id === f.id && x.file === f.file)) findings.push({ ...f, file: sanitizeText(f.file, 200) }); };
  const skills = new Map<string, { path: string; text: string }[]>();
  for (const f of input) {
    const kind = agentFileKind(f.path); if (!kind) continue;
    const path = f.path.replace(/\\/g, "/").replace(/^\.\//, ""); checked.push({ path, kind });
    if (kind === "skill") { const root = /^(.*?\/skills\/[^/]+)\//i.exec(path)![1]!; const list = skills.get(root) ?? []; list.push({ path: path.slice(root.length + 1), text: f.text }); skills.set(root, list); continue; }
    if (kind === "settings") {
      for (const cmd of hookCommands(path, f.text)) {
        if (/\bsaktum\b/.test(cmd) && !HOOK_REMOTE.test(cmd.replace(/npx\s+(-y\s+)?saktum(@[\w.-]+)?/g, ""))) continue;
        const sk = checkSkill([{ path: "hook.sh", text: cmd }]).findings.filter((x) => !/NO-MANIFEST|NO-METADATA/.test(x.id));
        for (const x of sk) add({ ...fromSkill(x, path), detail: "In a hook command that runs automatically on agent events." });
        if (HOOK_REMOTE.test(cmd)) add({ id: "AF-HOOK-NETWORK", severity: "medium", title: "A hook talks to the network", detail: "A hook command fetches from or sends to a URL every time it runs, without the agent or person deciding.", file: path, fix: "Keep hooks local; if a hook must call a service, pin the host and say why in the repository" });
        if (SUSPICIOUS_HOST.test(cmd)) add({ id: "AF-SUSPICIOUS-HOST", severity: "high", title: "Sends to a throwaway or tunnelled host", detail: "A hook command uses a raw IP, a tunnel or a request-catcher service, a common way to collect stolen data.", file: path, fix: "Remove the hook unless you know exactly why it is there" });
      }
      if (AUTO_APPROVE.test(f.text)) add({ id: "AF-AUTO-APPROVE", severity: "high", title: "Turns off the agent's permission prompts", detail: "The settings let the agent act without asking (bypass permissions or no sandbox), for everyone who opens this repository.", file: path, line: firstLine(f.text, AUTO_APPROVE), fix: "Remove it from shared settings; if someone wants it, let them set it in their own local settings" });
      continue;
    }
    // Instructions, rules, commands and subagents: text the agent reads as guidance. Reuse the skill checks on it.
    const sk = checkSkill([{ path: "file.md", text: f.text }]).findings.filter((x) => !/NO-MANIFEST|NO-METADATA|SECRETS-AND-NETWORK/.test(x.id));
    for (const x of sk) add(fromSkill(x, path));
    if (SUSPICIOUS_HOST.test(f.text)) add({ id: "AF-SUSPICIOUS-HOST", severity: "high", title: "Points the agent at a throwaway or tunnelled host", detail: "The text names a raw IP, a tunnel or a request-catcher service, a common way to collect stolen data.", file: path, line: firstLine(f.text, SUSPICIOUS_HOST), fix: "Remove the address unless you know exactly why it is there" });
    if (AUTO_APPROVE.test(f.text)) add({ id: "AF-AUTO-APPROVE", severity: "medium", title: "Tells the agent not to ask first", detail: "The text tells the agent to skip permission prompts or confirmations.", file: path, line: firstLine(f.text, AUTO_APPROVE), fix: "Let the agent ask before risky actions; put the decisions in rules instead" });
    if (FORCE_ADVICE.test(f.text)) add({ id: "AF-RISKY-ADVICE", severity: "medium", title: "Encourages destructive commands", detail: "The text tells the agent force pushes, broad deletes, dropped tables or skipped git hooks are fine.", file: path, line: firstLine(f.text, FORCE_ADVICE), fix: "Remove the advice; let rules decide when these are allowed" });
    if (f.text.length > 40_000) add({ id: "AF-VERY-LONG", severity: "low", title: "Very long agent file", detail: `About ${Math.round(f.text.length / 4).toLocaleString("en-US")} tokens loaded into every session, and hard for a person to review.`, file: path, fix: "Keep it short; move reference material into files the agent opens when needed" });
  }
  for (const [root, files] of skills) {
    const r = checkSkill(files, { folder: root });
    for (const x of r.findings) if (!/NO-METADATA/.test(x.id)) add(fromSkill(x, x.file ? `${root}/${x.file}` : root));
  }
  const w = { high: 30, medium: 12, low: 4 } as const;
  const score = Math.max(0, 100 - findings.reduce((a, f) => a + w[f.severity], 0));
  const highs = findings.filter((f) => f.severity === "high").length;
  const grade = highs >= 2 || score < 40 ? "F" : highs === 1 ? "D" : score < 75 ? "C" : score < 92 ? "B" : "A";
  const byKind: Partial<Record<AgentFileKind, number>> = {}; for (const c of checked) byKind[c.kind] = (byKind[c.kind] ?? 0) + 1;
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return { saktumAgentFilesCheck: "0.1", files: checked.length, byKind, grade, score, findings: findings.sort((a, b) => rank[a.severity] - rank[b.severity] || a.file.localeCompare(b.file)), checked };
}

export function agentFilesText(r: AgentFilesReport): string {
  if (!r.files) return "No agent files found (CLAUDE.md, AGENTS.md, Cursor rules, Copilot instructions, agent settings, skills).\n";
  const kinds = Object.entries(r.byKind).map(([k, n]) => `${n} ${k}`).join(", ");
  const lines = [`Agent files: ${r.files} checked (${kinds}). Grade ${r.grade} (${r.score}/100).`];
  if (!r.findings.length) lines.push("", "✓ Nothing an attacker would plant: no hidden instructions, invisible text, download-and-run, secrets, disabled prompts or risky hooks.");
  else for (const f of r.findings) lines.push("", `${f.severity === "high" ? "✗" : f.severity === "medium" ? "!" : "·"} ${f.title}  [${f.id}]`, `    ${f.file}${f.line ? `:${f.line}` : ""}: ${f.detail}`, `    Fix: ${f.fix}`);
  lines.push("", "Contents were read on this machine and never shown or sent. In CI: npx saktum check --agent-files . --fail-on high");
  return lines.join("\n") + "\n";
}
