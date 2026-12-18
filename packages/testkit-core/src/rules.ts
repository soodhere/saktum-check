// Repository rules for coding agents (.saktum/agents.yml) and the hook decision: the lean core of every agent hook.
// Moved out of v021.ts in v0.24 so a hook loads only what it needs (no MCP SDK, no schema validators); v021.ts re-exports it.
import { parse as parseYaml } from "yaml";
import { sanitizeText } from "./safe.js";
import { findSecret } from "./guards.js";
import { packageInstalls, packageLookalike } from "./packages-check.js";

/* ---------------------------------------------------------- 2. repository rules for coding agents ------------------ */

export interface RepoRules {
  version: 1; mode: "enforce" | "observe";
  commands: { deny: string[]; ask: string[] };
  files: { protect: string[]; ask: string[]; noRead: string[]; outsideRepo: "allow" | "ask" | "deny" };
  tools: { deny: string[]; ask: string[] };
  secrets: "deny" | "ask" | "off"; secretsExcept: string[]; receipts?: string;
  /** v0.22: package installs by agents (look-alike names; known vulnerabilities when osv is on). */
  packages: { lookalike: "deny" | "ask" | "off"; vulnerable: "deny" | "ask" | "off"; osv: boolean; allow: string[] };
  /** v0.22: MCP servers this repository's agents may use; an empty list means no check. */
  servers: { approved: string[]; unlisted: "deny" | "ask" | "off" };
  /** v0.22: git hooks (pre-push, pre-commit), the backstop that works whichever agent or person runs git. */
  git: { protectedBranches: string[]; forcePush: "deny" | "off"; secrets: "deny" | "off" };
  /** v0.23: which models coding agents may use (observed from the agent's own session record), and what happens otherwise. */
  models: { approved: string[]; unapproved: "deny" | "ask" | "off" };
  /** v0.23: prices for showing cost next to risk, in US dollars per million tokens, by model pattern. Empty: tokens only. */
  cost: { prices: Record<string, ModelPrice> };
  /** v0.26: how often a tool may run in one agent session or one minute; over the limit asks or denies. */
  limits: ToolLimit[];
}
import { parseLimits, type ToolLimit } from "./limits.js";
export interface ModelPrice { input: number; output: number; cacheRead?: number; cacheWrite?: number }

export const DEFAULT_RULES_YAML = `# Saktum repository rules: what coding agents may do in this repository.
# Checked before every agent action (Claude Code hook: saktum hook claude-code). Commit this file so the whole team
# shares it. Rules only tighten: they block or ask, never allow more than the agent's own settings.
# Patterns: plain text with * wildcards, or "re:" followed by a regular expression. Lists accept "!" to exclude.
version: 1
mode: enforce            # enforce | observe (observe records what would have been blocked, blocks nothing)

commands:                # shell commands, checked part by part (a && b; c | d)
  deny:
    - "re:^git\\\\s+push\\\\b.*\\\\s(--force|-f)(\\\\s|$)"        # force push (use --force-with-lease, which asks)
    - "re:^rm\\\\s+-[a-zA-Z]*(rf|fr)[a-zA-Z]*\\\\s+(/|~|\\\\$HOME|\\\\.|\\\\*)(\\\\s|/?$)"   # delete everything
    - "re:\\\\b(drop|truncate)\\\\s+(table|database|schema)\\\\b"   # destroy data
    - "re:(curl|wget)[^|]*\\\\|\\\\s*(sudo\\\\s+)?(sh|bash|zsh)\\\\b"   # run a script from the internet
  ask:
    - "git push*"
    - "git reset --hard*"
    - "git clean *"
    - "re:^rm\\\\s+-[a-zA-Z]*r"
    - "npm publish*"
    - "pnpm publish*"
    - "terraform apply*"
    - "terraform destroy*"
    - "kubectl delete *"
    - "kubectl apply *"
    - "gh pr merge*"
    - "gh release *"
    - "re:\\\\bgit\\\\b.*\\\\s--no-verify\\\\b"   # skipping the git hooks below

files:
  protect:               # agents may not change these
    - ".github/workflows/**"
    - ".saktum/**"
    - "*.pem"
    - "id_rsa*"
  ask:                   # changes need a person to say yes
    - "package.json"
    - "Dockerfile"
    - "*.tf"
  no_read:               # agents may not read these
    - ".env"
    - ".env.*"
    - "!.env.example"
    - "*.pem"
    - "id_rsa*"
  outside_repo: ask      # writing outside this repository: allow | ask | deny

tools:                   # any agent tool by name, including MCP tools (mcp__server__tool)
  deny: []
  ask:
    - "mcp__*__delete*"
    - "mcp__*__send*"

secrets: deny            # an action that carries a credential (API key, token, private key): deny | ask | off
secrets_except:          # files where realistic fake keys are expected (writes only)
  - "test/**"
  - "tests/**"
  - "**/fixtures/**"
  - "*.test.*"
  - "*.spec.*"
receipts: .saktum/receipts/   # signed, hash-chained record of every decision, one file per agent session
                              # (unique names, so branches never conflict; omit to keep none)

packages:                # packages agents install (npm, pip, uv, poetry, cargo, gem, go)
  lookalike: ask         # a name one or two characters from a popular package: deny | ask | off
  vulnerable: ask        # known vulnerabilities in an exact version: deny | ask | off (needs osv: on)
  osv: off               # on: check exact versions against the public OSV database (sends names and versions only)
  allow: []              # names that look like a popular package on purpose

servers:                 # MCP servers agents may use in this repository (rules init fills this from the project)
  approved: []           # empty: no check
  unlisted: ask          # a tool from a server not on the list: deny | ask | off

git:                     # git hooks (saktum rules init --git-hooks): a backstop for every agent and person
  protected_branches: [main, master]
  force_push: deny       # rewriting a protected branch's history: deny | off
  secrets: deny          # a commit that adds a credential (outside secrets_except): deny | off

models:                  # which models coding agents may use (read from the agent's session record; Claude Code)
  approved: []           # empty: no check. Patterns, for example claude-sonnet-* (saktum model approve adds one, signed)
  unapproved: ask        # a session on a model not approved: deny | ask | off

cost:                    # optional: show cost next to risk (saktum ui, saktum agents). Without prices, tokens only.
  prices: {}             # US dollars per million tokens, by model pattern, from your provider's price list. Example:
                         #   "claude-sonnet-*": { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 }

limits: []               # optional: how often a tool may run in one agent session or one minute; over: ask | deny
                         #   - { tool: Bash, per_minute: 30, over: ask }
                         #   - { tool: "mcp__*", per_session: 200, over: deny }
                         # A one-command stop for every agent here: saktum pilot pause (and saktum pilot resume)
`;

const list = (x: unknown, where: string): string[] => {
  if (x === undefined || x === null) return [];
  if (!Array.isArray(x) || x.some((y) => typeof y !== "string")) throw new Error(`${where} must be a list of text patterns.`);
  for (const p of x as string[]) if (p.replace(/^!/, "").startsWith("re:")) { try { new RegExp(p.replace(/^!/, "").slice(3)); } catch { throw new Error(`${where}: "${p}" is not a valid regular expression.`); } }
  return x as string[];
};
/** Parse and validate .saktum/agents.yml. Errors are plain sentences naming the field. */
export function parseRepoRules(text: string): RepoRules {
  let j: Record<string, unknown>;
  try { j = (parseYaml(text) ?? {}) as Record<string, unknown>; } catch (e) { throw new Error(`The rules file is not valid YAML: ${(e as Error).message.split("\n")[0]}`); }
  if (typeof j !== "object" || Array.isArray(j)) throw new Error("The rules file must be a YAML mapping.");
  if (j.version !== 1) throw new Error("version must be 1.");
  const c = (j.commands ?? {}) as Record<string, unknown>, f = (j.files ?? {}) as Record<string, unknown>, t = (j.tools ?? {}) as Record<string, unknown>;
  const mode = (j.mode ?? "enforce") as string; if (!["enforce", "observe"].includes(mode)) throw new Error("mode must be enforce or observe.");
  const secrets = (j.secrets ?? "deny") as string; if (!["deny", "ask", "off"].includes(secrets)) throw new Error("secrets must be deny, ask or off.");
  const outside = (f.outside_repo ?? "ask") as string; if (!["allow", "ask", "deny"].includes(outside)) throw new Error("files.outside_repo must be allow, ask or deny.");
  if (j.receipts !== undefined && typeof j.receipts !== "string") throw new Error("receipts must be a file path.");
  const pk = (j.packages ?? {}) as Record<string, unknown>, sv = (j.servers ?? {}) as Record<string, unknown>, g = (j.git ?? {}) as Record<string, unknown>;
  const one = <T extends string>(v: unknown, d: T, allowed: readonly T[], where: string): T => { const x = (v ?? d) as T; if (!allowed.includes(x)) throw new Error(`${where} must be ${allowed.join(", ").replace(/, ([^,]*)$/, " or $1")}.`); return x; };
  const onOff = (v: unknown, where: string): boolean => { if (v === undefined || v === null) return false; if (typeof v === "boolean") return v; if (v === "on") return true; if (v === "off") return false; throw new Error(`${where} must be on or off.`); };
  const packages = { lookalike: one(pk.lookalike, "ask", ["deny", "ask", "off"] as const, "packages.lookalike"), vulnerable: one(pk.vulnerable, "ask", ["deny", "ask", "off"] as const, "packages.vulnerable"), osv: onOff(pk.osv, "packages.osv"), allow: list(pk.allow, "packages.allow") };
  const servers = { approved: list(sv.approved, "servers.approved"), unlisted: one(sv.unlisted, "ask", ["deny", "ask", "off"] as const, "servers.unlisted") };
  const md = (j.models ?? {}) as Record<string, unknown>, co = (j.cost ?? {}) as Record<string, unknown>;
  const models = { approved: list(md.approved, "models.approved"), unapproved: one(md.unapproved, "ask", ["deny", "ask", "off"] as const, "models.unapproved") };
  const prices: Record<string, ModelPrice> = {};
  if (co.prices !== undefined && co.prices !== null) {
    if (typeof co.prices !== "object" || Array.isArray(co.prices)) throw new Error("cost.prices must be a mapping of model patterns to prices.");
    const num = (v: unknown, where: string, need: boolean): number | undefined => { if (v === undefined || v === null) { if (need) throw new Error(`${where} is required.`); return undefined; }
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10_000) throw new Error(`${where} must be a price in US dollars per million tokens.`); return v; };
    for (const [k, v] of Object.entries(co.prices as Record<string, unknown>)) {
      const x = (v ?? {}) as Record<string, unknown>; const w = `cost.prices["${sanitizeText(k, 60)}"]`;
      const cr = num(x.cache_read, `${w}.cache_read`, false), cw = num(x.cache_write, `${w}.cache_write`, false);
      prices[k] = { input: num(x.input, `${w}.input`, true)!, output: num(x.output, `${w}.output`, true)!, ...(cr !== undefined ? { cacheRead: cr } : {}), ...(cw !== undefined ? { cacheWrite: cw } : {}) };
    }
  }
  const git = { protectedBranches: list(g.protected_branches ?? ["main", "master"], "git.protected_branches"), forcePush: one(g.force_push, "deny", ["deny", "off"] as const, "git.force_push"), secrets: one(g.secrets, "deny", ["deny", "off"] as const, "git.secrets") };
  return { version: 1, mode: mode as RepoRules["mode"], commands: { deny: list(c.deny, "commands.deny"), ask: list(c.ask, "commands.ask") },
    files: { protect: list(f.protect, "files.protect"), ask: list(f.ask, "files.ask"), noRead: list(f.no_read, "files.no_read"), outsideRepo: outside as RepoRules["files"]["outsideRepo"] },
    tools: { deny: list(t.deny, "tools.deny"), ask: list(t.ask, "tools.ask") }, secrets: secrets as RepoRules["secrets"], secretsExcept: list(j.secrets_except, "secrets_except"), ...(j.receipts ? { receipts: j.receipts as string } : {}),
    packages, servers, git, models, cost: { prices }, limits: parseLimits(j.limits) };
}

const escapeRe = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
/** Text pattern: * matches anything (commands, tool names). re: is a case-insensitive regular expression. */
export function textMatch(pattern: string, s: string): boolean {
  if (pattern.startsWith("re:")) return new RegExp(pattern.slice(3), "i").test(s);
  return new RegExp(`^${escapeRe(pattern).replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i").test(s);
}
/** Path pattern, gitignore-like: no slash matches the name at any depth; ** spans folders; * stays within one. */
export function pathMatch(pattern: string, path: string): boolean {
  const p = path.replace(/\\/g, "/").replace(/^\.\//, "");
  if (pattern.startsWith("re:")) return new RegExp(pattern.slice(3), "i").test(p);
  const anchored = pattern.includes("/") && !pattern.endsWith("/**") ? pattern.replace(/^\//, "") : pattern.replace(/^\//, "");
  let re = "";
  for (let i = 0; i < anchored.length; i++) {
    const ch = anchored[i]!;
    if (ch === "*" && anchored[i + 1] === "*") { re += ".*"; i++; if (anchored[i + 1] === "/") i++; }
    else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += escapeRe(ch);
  }
  const rx = new RegExp(`^${re}$`);
  if (!pattern.includes("/")) return p.split("/").some((seg) => rx.test(seg));
  return rx.test(p) || (pattern.endsWith("/**") && rx.test(`${p}/`));
}
const matchList = (patterns: string[], s: string, m: (p: string, s: string) => boolean): string | undefined => {
  let hit: string | undefined;
  for (const p of patterns) { if (p.startsWith("!")) { if (m(p.slice(1), s)) hit = undefined; } else if (m(p, s)) hit = p; }
  return hit;
};

/** Split a shell command into the commands it runs, normalised (sudo, VAR=value prefixes, extra spaces removed). */
export function commandParts(command: string): string[] {
  const parts = command.split(/&&|\|\||;|\||\n|\$\(|`|\(|\)/).map((s) => s.trim()).filter(Boolean);
  return parts.map((s) => s.replace(/\s+/g, " ").replace(/^(sudo\s+|exec\s+|time\s+|command\s+|nohup\s+|env\s+)+/, "").replace(/^([A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "").replace(/^(sudo\s+)+/, ""))
    .flatMap((s) => { const m = s.match(/^(bash|sh|zsh)\s+-c\s+(['"])(.*)\2$/); return m ? [s, ...commandParts(m[3]!)] : [s]; });
}
/** A command as shown in a reason: never with a credential in it (reasons are kept in receipts). */
const shown = (p: string) => (findSecret(p) ? "(a command carrying a credential; not shown)" : sanitizeText(p, 120));
const tokens = (s: string) => s.split(/\s+/).map((t) => t.replace(/^['"]|['"]$/g, "").replace(/^[<>]+/, "")).filter(Boolean);

export interface HookInput { tool_name: string; tool_input: Record<string, unknown>; cwd?: string; session_id?: string; hook_event_name?: string; tool_use_id?: string; transcript_path?: string }
export interface HookDecision { decision: "deny" | "ask" | "none"; reason: string; rule?: string }

function relativeTo(root: string, file: string): { rel: string; outside: boolean } {
  const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "");
  const r = norm(root), f = norm(file);
  const abs = /^([A-Za-z]:)?\//.test(f);
  if (!abs) { const rel = f.replace(/^\.\//, ""); return { rel, outside: rel.startsWith("../") }; }
  if (f === r) return { rel: "", outside: false };
  if (f.toLowerCase().startsWith(`${r.toLowerCase()}/`)) return { rel: f.slice(r.length + 1), outside: false };
  return { rel: f, outside: true };
}

/** The decision for one coding-agent action under the repository rules. Deny beats ask; no match means "none" (the
 *  agent's own permission settings decide, unchanged). Shell checks are pattern checks, not a sandbox. */
export function decideToolUse(input: HookInput, rules: RepoRules, root: string): HookDecision {
  const denies: HookDecision[] = [], asks: HookDecision[] = [];
  const hit = (d: "deny" | "ask", reason: string, rule?: string) => (d === "deny" ? denies : asks).push({ decision: d, reason, ...(rule ? { rule } : {}) });
  const tool = input.tool_name, ti = input.tool_input ?? {};
  const t1 = matchList(rules.tools.deny, tool, textMatch); if (t1) hit("deny", `the repository rules block the tool ${tool}`, `tools.deny: ${t1}`);
  const t2 = matchList(rules.tools.ask, tool, textMatch); if (t2) hit("ask", `the repository rules ask a person before ${tool}`, `tools.ask: ${t2}`);
  const sv = rules.servers ?? { approved: [], unlisted: "off" };
  const mcp = tool.match(/^mcp__(.+?)__(.+)$/);
  if (mcp && sv.approved.length && sv.unlisted !== "off" && !sv.approved.some((a) => a.toLowerCase() === mcp[1]!.toLowerCase() || textMatch(a, mcp[1]!)))
    hit(sv.unlisted, `the MCP server "${sanitizeText(mcp[1]!, 60)}" is not on this repository's approved list (ask its maintainers for annotations with: saktum request; approve it in .saktum/agents.yml)`, "servers.approved");

  const writePaths: string[] = [], readPaths: string[] = [];
  if (["Write", "Edit", "MultiEdit"].includes(tool) && typeof ti.file_path === "string") writePaths.push(ti.file_path);
  if (tool === "NotebookEdit" && typeof ti.notebook_path === "string") writePaths.push(ti.notebook_path);
  if (tool === "Read" && typeof ti.file_path === "string") readPaths.push(ti.file_path);
  if (tool === "Grep" && typeof ti.path === "string") readPaths.push(ti.path);

  if (tool === "Bash" && typeof ti.command === "string") {
    const full = ti.command.replace(/\s+/g, " ").trim();
    const parts = [full, ...commandParts(ti.command)];
    for (const p of parts) {
      const d = matchList(rules.commands.deny, p, textMatch); if (d) { hit("deny", `the repository rules block this command: ${shown(p)}`, `commands.deny: ${d}`); break; }
    }
    for (const p of parts) {
      const a = matchList(rules.commands.ask, p, textMatch); if (a) { hit("ask", `the repository rules ask a person before: ${shown(p)}`, `commands.ask: ${a}`); break; }
    }
    const pk = rules.packages ?? { lookalike: "off", vulnerable: "off", osv: false, allow: [] };
    if (pk.lookalike !== "off") for (const ref of packageInstalls(ti.command)) {
      const like = packageLookalike(ref, pk.allow);
      if (like) hit(pk.lookalike, `the package "${sanitizeText(ref.name, 80)}" looks like the popular ${ref.ecosystem} package "${like}" (a common way to slip in malicious code); check the name before installing`, "packages.lookalike");
    }
    for (const p of commandParts(ti.command)) {
      const tk = tokens(p);
      for (const t of tk.slice(1)) if (matchList(rules.files.noRead, relativeTo(root, t).rel, pathMatch)) readPaths.push(t);
      const writes = /^(rm|mv|cp|tee|truncate|chmod|chown|ln|install|dd|rsync)\b/.test(p) || /^sed\s+(-[a-zA-Z]*i|--in-place)/.test(p) || /(^|\s)\d?>>?\s*\S/.test(p);
      if (writes) {
        const redirect = [...p.matchAll(/\d?>>?\s*([^\s;&|]+)/g)].map((m) => m[1]!);
        const targets = /^(cp|install|rsync|ln)\b/.test(p) ? tk.slice(-1) : /^(rm|mv|tee|truncate|chmod|chown|sed)\b/.test(p) ? tk.slice(1).filter((x) => !x.startsWith("-")) : [];
        writePaths.push(...targets, ...redirect.map((r) => r.replace(/^['"]|['"]$/g, "")));
      }
    }
  }
  for (const w of [...new Set(writePaths)]) {
    if (/^\/dev\/(null|stdout|stderr)$/.test(w)) continue;
    const { rel, outside } = relativeTo(root, w);
    const pr = matchList(rules.files.protect, rel, pathMatch); if (pr) hit("deny", `${sanitizeText(rel, 120)} is protected by the repository rules`, `files.protect: ${pr}`);
    const ak = matchList(rules.files.ask, rel, pathMatch); if (ak) hit("ask", `changing ${sanitizeText(rel, 120)} needs a person's yes under the repository rules`, `files.ask: ${ak}`);
    if (outside && rules.files.outsideRepo !== "allow") hit(rules.files.outsideRepo, `${sanitizeText(w, 120)} is outside this repository`, "files.outside_repo");
  }
  for (const r of [...new Set(readPaths)]) {
    const { rel } = relativeTo(root, r);
    const nr = matchList(rules.files.noRead, rel, pathMatch); if (nr) hit("deny", `the repository rules keep ${sanitizeText(rel, 120)} away from agents`, `files.no_read: ${nr}`);
  }
  const exempt = ["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool) && writePaths.length > 0 && writePaths.every((w) => matchList(rules.secretsExcept, relativeTo(root, w).rel, pathMatch));
  if (rules.secrets !== "off" && !exempt && !["Read", "Grep", "Glob", "LS"].includes(tool)) {
    const kind = findSecret(JSON.stringify(ti));
    if (kind) hit(rules.secrets, `this action carries a credential (${kind}); the value is not shown`, "secrets");
  }
  return denies[0] ?? asks[0] ?? { decision: "none", reason: "within the repository rules" };
}

/** The Claude Code PreToolUse hook answer for a decision (nothing to print when no rule applies). */
export function claudeCodeHookOutput(d: HookDecision, mode: RepoRules["mode"]): string | undefined {
  if (d.decision === "none" || mode === "observe") return undefined;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: d.decision, permissionDecisionReason: `Saktum: ${d.reason}${d.rule ? ` (${d.rule})` : ""}.` } });
}

/** Add the Saktum hook to a Claude Code settings object (idempotent; other hooks and settings untouched). */
/** Add the Saktum hook to a Claude Code settings object: PreToolUse decides; PostToolUse records what actually ran (so
 *  an "ask" receipt is followed by proof the person said yes). Idempotent; other hooks and settings untouched. */
export function withClaudeCodeHook(settings: Record<string, unknown>, command: string): { settings: Record<string, unknown>; changed: boolean } {
  const hooks = { ...((settings.hooks ?? {}) as Record<string, unknown[]>) };
  let changed = false;
  // v0.23: Stop records the session's model and token use (a signed Usage receipt) for cost next to risk.
  for (const ev of ["PreToolUse", "PostToolUse", "Stop"]) {
    const list = [...((hooks[ev] ?? []) as { matcher?: string; hooks?: { type: string; command: string }[] }[])];
    if (JSON.stringify(list).includes("hook claude-code")) continue;
    list.push({ hooks: [{ type: "command", command }] }); hooks[ev] = list; changed = true;
  }
  return changed ? { settings: { ...settings, hooks }, changed } : { settings, changed };
}

