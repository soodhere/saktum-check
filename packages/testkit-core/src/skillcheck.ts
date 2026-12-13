// Grading an agent skill (v0.23; own module since v0.25 so the website's in-page checks can use it). Text patterns only:
// no file system, network or signing code here.
import { findSecret } from "./guards.js";
import { HIDDEN_INSTRUCTION } from "./patterns.js";
import { sanitizeText } from "./safe.js";
import { packageInstalls, packageLookalike } from "./packages-check.js";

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

