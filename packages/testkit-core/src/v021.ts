// v0.21: traction. Free entry points that spread on their own:
//  1. exposure: a passive assessment of every agent client on a machine (reads configuration only, starts nothing),
//     merged across machines into one organisation report.
//  2. repository rules: .saktum/agents.yml, enforced on coding agents before each tool call (Claude Code PreToolUse hook).
//     Rules only tighten: they block or ask, never grant more than the agent's own settings.
//  3. work receipts for pull requests: a verified summary of what an agent did, from its receipt logs.
//  4. maintainer requests: a polite issue text with exact fixes (Saktum never posts anything itself).
//  5. GRC rows: evidence mapped to controls, as CSV for audit tools.
// Pure functions here; the CLI handles files, keys and output. Secrets are counted, never output.
import { parse as parseYaml } from "yaml";
import type { ToolDef } from "@saktum/transports";
import { sanitizeText } from "./safe.js";
import { findSecret } from "./guards.js";
import { lookalikeOf } from "./v018.js";
import { redactCommand, redactUrl } from "./fleet.js";
import { contextCost } from "./analysers.js";
import { draftTools } from "./draft.js";
import { verifyReceiptsWithTrust } from "./v018.js";
import type { ReceiptLogEntry } from "./receipts.js";
import type { ConfiguredServer } from "./scanconfig.js";
import type { Framework } from "./crosswalk.js";
import { packageInstalls, packageLookalike } from "./packages-check.js";

/* ------------------------------------------------------------------ 1. exposure ------------------------------------ */

type Severity = "high" | "medium" | "low";
export interface ExposureServer {
  name: string; client: string; launch: "npx" | "uvx" | "docker" | "remote" | "local" | "saktum"; package?: string; pinned: boolean | null;
  governed: boolean; capabilities: string[]; target: string; secretsInConfig: number; lookalike?: string; insecureRemote?: boolean;
}
export interface ExposureFinding { id: string; severity: Severity; title: string; meaning: string; fix: string; items: string[] }
export interface ExposureReport {
  exposureFormat: "0.1"; machine: string; generatedAt: string; clients: string[]; servers: ExposureServer[];
  findings: ExposureFinding[]; score: number; level: "low" | "medium" | "high"; governed: number; codingAgentRules: boolean;
  /** v0.22 (additive): each agent client drawn as parts, and one plain sentence for the top of the report. */
  agents?: AgentMap[]; story?: string; skills?: number;
}
/** v0.22: an installed agent skill (instructions and maybe scripts an agent loads). Contents are never output. */
export interface SkillInfo { name: string; source: string; scripts: number; hidden: boolean }
export type PartStatus = "exposed" | "ok" | "none";
export const AGENT_PARTS = ["Inputs", "Instructions", "Tools", "Data", "Outside", "Keys", "Supply"] as const;
export interface AgentMap { client: string; parts: { part: (typeof AGENT_PARTS)[number]; status: PartStatus; why: string }[]; exposed: number; total: number }
export interface SettingsFile { client: string; file: string; json: unknown }

/** Extra places agents keep configuration, on top of configLocations(): coding-agent settings and more MCP clients. */
export function exposureLocations(home: string, cwd: string, platform: string, appData?: string): { mcp: { client: string; file: string }[]; settings: { client: string; file: string }[] } {
  const sep = platform === "win32" ? "\\" : "/";
  return {
    mcp: [{ client: "Windsurf", file: `${home}${sep}.codeium${sep}windsurf${sep}mcp_config.json` },
      ...(["mcp.json", "settings.json"].map((f) => ({ client: "VS Code (user)", file: platform === "win32" ? `${appData ?? `${home}\\AppData\\Roaming`}\\Code\\User\\${f}`
        : platform === "darwin" ? `${home}/Library/Application Support/Code/User/${f}` : `${home}/.config/Code/User/${f}` })))],
    settings: [
      { client: "Claude Code (user settings)", file: `${home}${sep}.claude${sep}settings.json` },
      { client: "Claude Code (project settings)", file: `${cwd}${sep}.claude${sep}settings.json` },
      { client: "Claude Code (local settings)", file: `${cwd}${sep}.claude${sep}settings.local.json` }
    ]
  };
}

// Likely capabilities from a server's name, package and address. A guess for exposure only, labelled as such; the
// deep check (saktum scan-config --yes) reads the real tool definitions.
const CAP_HINTS: { cap: string; re: RegExp }[] = [
  { cap: "runs commands", re: /shell|terminal|\bexec|bash|command|desktop-commander|docker|kubernetes|k8s|ssh/i },
  { cap: "files", re: /filesystem|\bfs\b|file-?system|files\b/i },
  { cap: "private data", re: /postgres|mysql|sqlite|mongo|supabase|database|\bdb\b|redis|snowflake|bigquery|gmail|email|outlook|drive|notion|slack|jira|linear|salesforce|hubspot|github|gitlab|calendar|stripe|airtable|confluence|memory/i },
  { cap: "untrusted content", re: /fetch|browser|puppeteer|playwright|brave|search|\bweb\b|scrape|crawl|firecrawl|tavily|exa\b|gmail|email|slack|github|reddit|youtube/i },
  { cap: "sends out", re: /slack|gmail|email|discord|teams|telegram|twilio|sendgrid|github|gitlab|fetch|http|webhook|twitter|linkedin/i },
  { cap: "money", re: /stripe|paypal|payment|shopify|coinbase|wallet|billing/i }
];
const RISKY = new Set(["runs commands", "money", "sends out", "private data"]);
const SECRET_KEY = /(key|token|secret|password|passwd|auth|bearer|credential|cookie|pat)\b|_(key|token|secret)$/i;
const isReference = (v: string) => /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$|^\$\{(env|input):[^}]+\}$|^env:|^keychain:/.test(v.trim());
const EXACT_VERSION = /^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/;

function launchOf(x: ConfiguredServer): Pick<ExposureServer, "launch" | "package" | "pinned" | "governed"> {
  const args = x.args ?? [];
  const all = [x.command ?? "", ...args].join(" ");
  if (x.url) {
    const auth = Object.entries(x.headers ?? {}).find(([k]) => k.toLowerCase() === "authorization")?.[1] ?? "";
    return { launch: "remote", pinned: null, governed: /\/mcp\/[^/]+\/?$/.test(x.url) && /sgw_/.test(auth) };
  }
  if (` ${all} `.includes(" proxy ") && all.includes("saktum")) return { launch: "saktum", pinned: null, governed: true };
  const cmd = (x.command ?? "").replace(/\\/g, "/").split("/").pop()!.replace(/\.(cmd|exe)$/i, "");
  if (cmd === "npx" || cmd === "bunx" || cmd === "pnpm" && args[0] === "dlx") {
    const pkg = args.filter((a) => a !== "dlx").find((a) => !a.startsWith("-"));
    if (!pkg) return { launch: "npx", pinned: false, governed: false };
    const at = pkg.lastIndexOf("@");
    const version = at > 0 ? pkg.slice(at + 1) : "";
    return { launch: "npx", package: at > 0 ? pkg.slice(0, at) : pkg, pinned: EXACT_VERSION.test(version), governed: false };
  }
  if (cmd === "uvx" || cmd === "uv" || cmd === "pipx") {
    const pkg = args.filter((a) => a !== "run" && a !== "tool").find((a) => !a.startsWith("-"));
    if (!pkg) return { launch: "uvx", pinned: false, governed: false };
    const m = pkg.match(/^([A-Za-z0-9_.\-[\]]+)(==|@)(.+)$/);
    return { launch: "uvx", package: m ? m[1]! : pkg, pinned: m ? EXACT_VERSION.test(m[3]!) || /^\d+(\.\d+)*$/.test(m[3]!) : false, governed: false };
  }
  if (cmd === "docker" || cmd === "podman") {
    const i = args.findIndex((a, k) => k > 0 && !a.startsWith("-") && args[k - 1] !== "-e" && args[k - 1] !== "--env" && args[k - 1] !== "-v" && args[k - 1] !== "--name" && args[k - 1] !== "--network" && /[/:]|^[a-z0-9]/.test(a) && a !== "run");
    const img = i > 0 ? args[i]! : "";
    return { launch: "docker", package: img.split("@")[0]!.replace(/:[^/]+$/, ""), pinned: /@sha256:/.test(img) || (/:[^/]+$/.test(img) && !/:latest$/.test(img)), governed: false };
  }
  return { launch: "local", pinned: null, governed: false };
}

function secretsIn(x: ConfiguredServer): number {
  let n = 0;
  for (const [k, v] of Object.entries(x.env ?? {})) if (v && !isReference(v) && (SECRET_KEY.test(k) || findSecret(v))) n++;
  for (const [k, v] of Object.entries(x.headers ?? {})) if (v && !isReference(v.replace(/^Bearer\s+/i, "")) && (/authorization|token|key|cookie/i.test(k) || findSecret(v))) n++;
  const args = x.args ?? [];
  args.forEach((a, i) => {
    const eq = a.indexOf("=");
    if (a.startsWith("-") && eq > 0 && SECRET_KEY.test(a.slice(0, eq)) && !isReference(a.slice(eq + 1))) n++;
    else if (a.startsWith("-") && SECRET_KEY.test(a) && args[i + 1] && !args[i + 1]!.startsWith("-") && !isReference(args[i + 1]!)) n++;
    else if (!a.startsWith("-") && findSecret(a)) n++;
  });
  if (x.url && /[?&](api[_-]?key|token|key|access_token|secret)=/i.test(x.url)) n++;
  n += args.filter((a) => /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i.test(a)).length;
  return n;
}

const homeless = (s: string, home?: string) => (home ? s.split(home).join("~") : s).replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1\u2039redacted\u203a@");

/** Passive exposure assessment for one machine: what agents can reach, and what nothing governs. */
export function assessExposure(input: { machine: string; servers: ConfiguredServer[]; settings: SettingsFile[]; skills?: SkillInfo[]; home?: string; now?: Date }): ExposureReport {
  const servers: ExposureServer[] = input.servers.filter((x) => !x.disabled).map((x) => {
    const l = launchOf(x);
    let host = ""; try { host = x.url ? new URL(x.url).hostname : ""; } catch { /* not a URL */ }
    const hint = `${x.name} ${l.package ?? ""} ${host}`;
    const capabilities = CAP_HINTS.filter((c) => c.re.test(hint)).map((c) => c.cap);
    const look = l.package && l.launch === "npx" ? lookalikeOf(l.package) : undefined;
    const insecure = x.url ? /^http:\/\//i.test(x.url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(x.url) : false;
    return { name: sanitizeText(x.name, 80), client: x.client, ...l, capabilities, target: homeless(x.url ? redactUrl(x.url) : redactCommand(x.command, x.args), input.home),
      secretsInConfig: secretsIn(x), ...(look ? { lookalike: look } : {}), ...(insecure ? { insecureRemote: true } : {}) };
  });
  const clients = [...new Set([...servers.map((s) => s.client), ...input.settings.map((s) => s.client)])];
  const findings: ExposureFinding[] = [];
  const add = (f: ExposureFinding) => { if (f.items.length) findings.push(f); };

  const ungoverned = servers.filter((s) => !s.governed && s.capabilities.some((c) => RISKY.has(c)));
  add({ id: "EXP-UNGOVERNED", severity: ungoverned.some((s) => s.capabilities.includes("runs commands") || s.capabilities.includes("money")) ? "high" : "medium",
    title: "Agents can act through servers that nothing checks",
    meaning: "These servers can likely run commands, move money, send messages or read private data. Today an agent's call goes straight through: no rule, no approval, no record.",
    fix: "Run saktum setup to put each one behind the Saktum proxy (backup and undo included), then add a mandate for what the agent may do.",
    items: ungoverned.map((s) => `${s.name} (${s.client}): ${s.capabilities.join(", ")}`) });

  for (const c of [...new Set(servers.map((s) => s.client))]) {
    const caps = new Set(servers.filter((s) => s.client === c && !s.governed).flatMap((s) => s.capabilities));
    if (caps.has("private data") && caps.has("untrusted content") && caps.has("sends out"))
      add({ id: "EXP-TRIFECTA", severity: "high", title: `${c}: one agent can read private data, read untrusted content and send data out`,
        meaning: "This is the combination behind well-known agent data leaks: a web page or email tells the agent to send private data somewhere, and it can.",
        fix: "Govern these servers and add a flow rule so that sending after reading private data needs approval (saktum proxy --flows).",
        items: servers.filter((s) => s.client === c && !s.governed && s.capabilities.length).map((s) => `${s.name}: ${s.capabilities.join(", ")}`) });
  }
  add({ id: "EXP-SECRETS", severity: "medium", title: "Credentials stored in plain text in agent configuration",
    meaning: "Anyone or anything that can read these files (backups, sync tools, other agents, malware) gets the credentials. Values are not shown in this report.",
    fix: "Move each credential to an environment variable or the system keychain and reference it from the configuration.",
    items: servers.filter((s) => s.secretsInConfig > 0).map((s) => `${s.name} (${s.client}): ${s.secretsInConfig} credential(s)`) });
  add({ id: "EXP-LOOKALIKE", severity: "high", title: "Package names that look like popular servers",
    meaning: "A name one or two characters away from a popular package is a common way to slip in malicious code.",
    fix: "Check the publisher and repository of each package; replace it with the official package if it is a typo.",
    items: servers.filter((s) => s.lookalike).map((s) => `${s.package} looks like ${s.lookalike}`) });
  add({ id: "EXP-UNPINNED", severity: "medium", title: "Servers that update themselves without review",
    meaning: "With no exact version, each start can download new code. A compromised release reaches your agents on the next start.",
    fix: "Pin each package to an exact version (for example name@1.4.2) and update deliberately.",
    items: servers.filter((s) => s.pinned === false).map((s) => `${s.package ?? s.name} (${s.client})`) });
  add({ id: "EXP-HTTP", severity: "high", title: "Remote servers reached without encryption",
    meaning: "Requests and credentials travel in clear text and can be read or changed on the network.",
    fix: "Use the server's https address.", items: servers.filter((s) => s.insecureRemote).map((s) => `${s.name}: ${s.target}`) });

  let codingAgentRules = false;
  for (const s of input.settings) {
    const j = (s.json ?? {}) as { permissions?: { defaultMode?: string; allow?: unknown[] }; enableAllProjectMcpServers?: boolean; hooks?: unknown };
    if (JSON.stringify(j.hooks ?? {}).includes("hook claude-code")) codingAgentRules = true;
    if (j.permissions?.defaultMode === "bypassPermissions")
      add({ id: "EXP-BYPASS", severity: "high", title: `${s.client}: the coding agent runs every action without asking`,
        meaning: "Permission prompts are switched off: shell commands, file changes and pushes happen without a person seeing them.",
        fix: "Remove defaultMode bypassPermissions, or keep it and add repository rules (saktum rules init) so dangerous actions are still blocked.", items: [homeless(s.file, input.home)] });
    const broad = (j.permissions?.allow ?? []).filter((a): a is string => typeof a === "string" && /^Bash(\((\*|:\*|\*:\*)?\))?$/.test(a.trim()));
    if (broad.length) add({ id: "EXP-SHELL", severity: "high", title: `${s.client}: any shell command is pre-approved`,
      meaning: "The agent can run any command, including deleting files or pushing code, without a prompt.",
      fix: "Replace the broad rule with specific commands (for example Bash(npm test)), and add repository rules for the dangerous ones.", items: [`${homeless(s.file, input.home)}: ${broad.join(", ")}`] });
    if (j.enableAllProjectMcpServers === true) add({ id: "EXP-PROJECT-MCP", severity: "medium", title: `${s.client}: servers from any cloned project load without review`,
      meaning: "A repository can add an MCP server that starts on your machine when you open it.",
      fix: "Turn off enableAllProjectMcpServers and approve project servers one by one.", items: [homeless(s.file, input.home)] });
  }
  if (clients.some((c) => c.startsWith("Claude Code")) && !codingAgentRules)
    add({ id: "EXP-NO-RULES", severity: "low", title: "Coding agents have no repository rules", meaning: "Nothing stops a coding agent from force-pushing, deleting data or editing CI workflows other than its own prompts.",
      fix: "Run saktum rules init in each repository: a rules file the whole team shares, checked before every action.", items: ["Claude Code"] });
  // v0.22: a governed agent that also loads ungoverned risky servers (like a padlock page loading insecure content)
  for (const c of [...new Set(servers.map((s) => s.client))]) {
    const mine = servers.filter((s) => s.client === c);
    const loose = mine.filter((s) => !s.governed && s.capabilities.some((x) => RISKY.has(x)));
    if (mine.some((s) => s.governed) && loose.length)
      add({ id: "EXP-MIXED-TRUST", severity: "medium", title: `${c}: governed and ungoverned servers side by side`,
        meaning: "Some of this agent's servers run through governance, but others with risky capabilities do not. The agent can route around the rules by using the ungoverned ones.",
        fix: "Put the remaining servers behind the same proxy or gateway (saktum setup), or remove them.", items: loose.map((s) => `${s.name}: ${s.capabilities.join(", ")}`) });
  }
  const skills = input.skills ?? [];
  add({ id: "EXP-SKILL-HIDDEN", severity: "high", title: "Agent skills with hidden instructions",
    meaning: "A skill's instructions contain text that tries to steer the agent covertly (for example hidden or invisible directions). Skills run with the agent's full permissions.",
    fix: "Open each skill and remove it unless you trust its author and understand the text; reinstall from the original source.", items: skills.filter((k) => k.hidden).map((k) => `${sanitizeText(k.name, 60)} (${sanitizeText(k.source, 60)})`) });
  add({ id: "EXP-SKILLS", severity: "low", title: `${skills.filter((k) => k.scripts > 0).length} agent skill(s) include scripts`,
    meaning: "Skills are instructions an agent loads when a task needs them; scripts in a skill run with the agent's permissions, like a package you installed. Usually nobody reviews them.",
    fix: "Keep only skills from authors you trust, and let the repository rules decide what their commands may do (saktum rules init).", items: skills.filter((k) => k.scripts > 0).map((k) => `${sanitizeText(k.name, 60)} (${sanitizeText(k.source, 60)}): ${k.scripts} script file(s)`) });
  if (servers.length > 10) add({ id: "EXP-SPRAWL", severity: "low", title: `${servers.length} MCP servers configured`,
    meaning: "Each server adds tools to every agent turn: more cost, more ways in, and harder tool choice.", fix: "Remove servers you no longer use; saktum scan-config shows what each one costs.", items: [`${servers.length} servers`] });

  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const score = Math.min(100, findings.reduce((n, f) => n + ({ high: 25, medium: 10, low: 3 })[f.severity], 0));
  const agents = agentMaps(servers, findings, skills);
  return { exposureFormat: "0.1", machine: sanitizeText(input.machine, 80), generatedAt: (input.now ?? new Date()).toISOString(), clients, servers, findings, score,
    level: score >= 50 ? "high" : score >= 20 ? "medium" : "low", governed: servers.filter((s) => s.governed).length, codingAgentRules,
    agents, story: exposureStory(agents, servers), skills: skills.length };
}

const FAMILIES = ["Claude Desktop", "Claude Code", "Cursor", "VS Code", "Windsurf"];
const familyOf = (c: string) => FAMILIES.find((f) => c.startsWith(f)) ?? c.replace(/\s*\(.*$/, "");
/** v0.22: each agent client as seven parts. A part is exposed when something reaches it that nothing checks. */
export function agentMaps(servers: ExposureServer[], findings: ExposureFinding[], skills: SkillInfo[] = []): AgentMap[] {
  const fams = [...new Set([...servers.map((s) => familyOf(s.client)), ...findings.flatMap((f) => (f.title.includes(":") ? [familyOf(f.title.split(":")[0]!)] : [])).filter((x) => FAMILIES.includes(x))])];
  return fams.map((client) => {
    const mine = servers.filter((s) => familyOf(s.client) === client);
    const flag = (id: string) => findings.some((f) => f.id === id && familyOf(f.title.split(":")[0]!) === client);
    const cap = (c: string) => ({ any: mine.some((s) => s.capabilities.includes(c)), loose: mine.filter((s) => !s.governed && s.capabilities.includes(c)) });
    const part = (present: boolean, exposedWhy: string | undefined, okWhy: string): { status: PartStatus; why: string } => (exposedWhy ? { status: "exposed", why: exposedWhy } : present ? { status: "ok", why: okWhy } : { status: "none", why: "nothing found" });
    const n = (xs: ExposureServer[]) => `${xs.length} server${xs.length === 1 ? "" : "s"} nothing checks`;
    const untrusted = cap("untrusted content"), priv = cap("private data"), out = cap("sends out"), cmd = cap("runs commands"), money = cap("money");
    const hiddenSkills = client === "Claude Code" ? skills.filter((k) => k.hidden).length : 0;
    const secrets = mine.reduce((k, s) => k + s.secretsInConfig, 0);
    const supply = mine.filter((s) => s.lookalike || s.pinned === false);
    const parts = [
      { part: "Inputs" as const, ...part(untrusted.any, untrusted.loose.length ? `reads untrusted content (web, email, issues) through ${n(untrusted.loose)}` : undefined, "untrusted content only through governed servers") },
      { part: "Instructions" as const, ...part(client === "Claude Code" ? skills.length > 0 || flag("EXP-PROJECT-MCP") : flag("EXP-PROJECT-MCP"),
        hiddenSkills ? `${hiddenSkills} skill(s) with hidden instructions` : flag("EXP-PROJECT-MCP") ? "servers from any cloned project load without review" : undefined, "skills and project servers reviewed") },
      { part: "Tools" as const, ...part(cmd.any || money.any || flag("EXP-BYPASS") || flag("EXP-SHELL"),
        flag("EXP-BYPASS") ? "every action runs without asking" : flag("EXP-SHELL") ? "any shell command is pre-approved" : cmd.loose.length + money.loose.length ? `runs commands or moves money through ${n([...cmd.loose, ...money.loose])}` : undefined, "risky tools behind rules and approvals") },
      { part: "Data" as const, ...part(priv.any, priv.loose.length ? `reads private data through ${n(priv.loose)}` : undefined, "private data only through governed servers") },
      { part: "Outside" as const, ...part(out.any || mine.some((s) => s.insecureRemote), mine.some((s) => s.insecureRemote) ? "talks to a remote server without encryption" : out.loose.length ? `sends data out through ${n(out.loose)}` : undefined, "sending out only through governed servers") },
      { part: "Keys" as const, ...part(mine.length > 0, secrets ? `${secrets} credential(s) in plain text in its configuration` : undefined, "no credentials stored in plain text") },
      { part: "Supply" as const, ...part(mine.some((s) => s.package), supply.some((s) => s.lookalike) ? "a package name that imitates a popular server" : supply.length ? `${supply.length} server(s) update themselves without review` : undefined, "servers pinned to exact versions") }
    ];
    const total = parts.filter((p) => p.status !== "none").length;
    return { client, parts, exposed: parts.filter((p) => p.status === "exposed").length, total };
  }).filter((a) => a.total > 0).sort((a, b) => b.exposed - a.exposed);
}
/** v0.22: one plain sentence for the top of the report. */
export function exposureStory(agents: AgentMap[], servers: ExposureServer[]): string {
  const worst = agents[0];
  if (!worst || worst.exposed === 0) return servers.length ? `No exposed parts found: ${servers.length} server${servers.length === 1 ? "" : "s"} checked, and every risky one is governed.` : "No agent configuration found.";
  const ex = worst.parts.filter((p) => p.status === "exposed");
  const trif = ["Inputs", "Data", "Outside"].every((x) => ex.some((p) => p.part === x));
  return `${worst.client}: ${worst.exposed} of ${worst.total} parts exposed (${ex.map((p) => p.part.toLowerCase()).join(", ")})${trif ? "; it can read untrusted content and private data and send data out, the combination behind well-known agent leaks" : ""}${agents.length > 1 ? `. ${agents.length - 1} other agent client${agents.length > 2 ? "s" : ""} below` : ""}.`;
}

export interface OrgExposure {
  generatedAt: string; machines: number; machineLevels: { machine: string; level: string; score: number }[];
  servers: (Omit<ExposureServer, "client"> & { clients: string[]; machines: number })[];
  findings: (ExposureFinding & { machines: number })[]; level: "low" | "medium" | "high"; score: number; governedShare: number; codingAgentRules: number;
  agents?: AgentMap[]; story?: string;
}
/** Merge exposure reports from many machines into one organisation view. Machine names can be replaced (anonymise). */
export function mergeExposure(reports: ExposureReport[], o: { anonymise?: boolean } = {}): OrgExposure {
  const names = reports.map((r, i) => (o.anonymise ? `machine ${i + 1}` : r.machine));
  const servers = new Map<string, OrgExposure["servers"][number] & { _m: Set<string> }>();
  reports.forEach((r, i) => r.servers.forEach((s) => {
    const key = s.package ?? s.target;
    const { client: _c, ...rest } = s;
    const e = servers.get(key) ?? { ...rest, clients: [] as string[], machines: 0, _m: new Set<string>() };
    if (!e.clients.includes(s.client)) e.clients.push(s.client);
    e._m.add(names[i]!); e.governed = e.governed && s.governed; e.secretsInConfig = Math.max(e.secretsInConfig, s.secretsInConfig);
    servers.set(key, e);
  }));
  const findings = new Map<string, ExposureFinding & { machines: number; _m: Set<string> }>();
  reports.forEach((r, i) => r.findings.forEach((f) => {
    const key = f.id === "EXP-SPRAWL" ? f.id : `${f.id}|${f.title}`;
    const e = findings.get(key) ?? { ...f, title: f.id === "EXP-SPRAWL" ? "Many MCP servers configured" : f.title, items: [] as string[], machines: 0, _m: new Set<string>() };
    e._m.add(names[i]!); for (const it of f.items) if (!e.items.includes(it) && e.items.length < 50) e.items.push(it);
    findings.set(key, e);
  }));
  const list = [...servers.values()].map(({ _m, ...s }) => ({ ...s, machines: _m.size })).sort((a, b) => b.machines - a.machines || a.name.localeCompare(b.name));
  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  const fl = [...findings.values()].map(({ _m, ...f }) => ({ ...f, machines: _m.size })).sort((a, b) => order[a.severity] - order[b.severity] || b.machines - a.machines);
  const score = reports.length ? Math.max(...reports.map((r) => r.score)) : 0;
  const total = reports.reduce((n, r) => n + r.servers.length, 0);
  // agents: a part counts as exposed if it is exposed on any machine (the report shows the worst case)
  const am = new Map<string, AgentMap>();
  for (const r of reports) for (const a of r.agents ?? []) {
    const e = am.get(a.client) ?? { client: a.client, parts: a.parts.map((p) => ({ ...p })), exposed: 0, total: 0 };
    if (am.has(a.client)) a.parts.forEach((p, k) => { const cur = e.parts[k]!; if (p.status === "exposed" || (p.status === "ok" && cur.status === "none")) e.parts[k] = { ...p }; });
    am.set(a.client, e);
  }
  const agents = [...am.values()].map((a) => ({ ...a, exposed: a.parts.filter((p) => p.status === "exposed").length, total: a.parts.filter((p) => p.status !== "none").length })).sort((a, b) => b.exposed - a.exposed);
  const story = reports.length === 1 ? reports[0]!.story ?? exposureStory(agents, reports[0]!.servers) : exposureStory(agents, reports.flatMap((r) => r.servers)).replace(/\.$/, ` (across ${reports.length} machines).`);
  return { generatedAt: new Date().toISOString(), machines: reports.length, machineLevels: reports.map((r, i) => ({ machine: names[i]!, level: r.level, score: r.score })),
    servers: list, findings: fl, score, level: score >= 50 ? "high" : score >= 20 ? "medium" : "low",
    governedShare: total ? Math.round((reports.reduce((n, r) => n + r.governed, 0) / total) * 100) : 0, codingAgentRules: reports.filter((r) => r.codingAgentRules).length,
    ...(agents.length ? { agents } : {}), ...(story ? { story } : {}) };
}

/** Anonymous totals a person may choose to add to the public "State of agent exposure": counts and fixed labels only.
 *  No names, packages, paths, machines or hosts. Shared only when the person opens the pre-filled issue and submits it. */
export interface ExposureContribution {
  saktumExposure: "0.1"; version: string; level: "low" | "medium" | "high"; score: number; clients: string[]; servers: number; governed: number;
  findings: Record<string, number>; capabilities: Record<string, number>; launch: Record<string, number>; unpinned: number; withCredentials: number; codingAgentRules: boolean;
}
export const CONTRIBUTION_FINDINGS = ["EXP-UNGOVERNED", "EXP-TRIFECTA", "EXP-SECRETS", "EXP-LOOKALIKE", "EXP-UNPINNED", "EXP-HTTP", "EXP-BYPASS", "EXP-SHELL", "EXP-PROJECT-MCP", "EXP-NO-RULES", "EXP-SPRAWL", "EXP-MIXED-TRUST", "EXP-SKILLS", "EXP-SKILL-HIDDEN"] as const;
export const CONTRIBUTION_CLIENTS = ["Claude Desktop", "Claude Code", "Cursor", "VS Code", "Windsurf", "other"] as const;
const clientFamily = (c: string) => CONTRIBUTION_CLIENTS.find((k) => k !== "other" && c.startsWith(k)) ?? "other";
export function exposureContribution(r: ExposureReport, version: string): ExposureContribution {
  const count = <T extends string>(xs: T[]) => xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
  return { saktumExposure: "0.1", version, level: r.level, score: r.score, clients: [...new Set(r.clients.map(clientFamily))].sort(), servers: r.servers.length, governed: r.governed,
    findings: count(r.findings.map((f) => f.id).filter((id) => (CONTRIBUTION_FINDINGS as readonly string[]).includes(id))),
    capabilities: count(r.servers.flatMap((s) => s.capabilities.filter((c) => CAP_HINTS.some((h) => h.cap === c)))),
    launch: count(r.servers.map((s) => s.launch)), unpinned: r.servers.filter((s) => s.pinned === false).length,
    withCredentials: r.servers.filter((s) => s.secretsInConfig > 0).length, codingAgentRules: r.codingAgentRules };
}
/** The pre-filled public issue (the person reviews it, and submits it or not). */
export function contributionUrl(c: ExposureContribution, repo = "soodhere/saktum-index"): string {
  const body = ["Anonymous totals from `saktum exposure` (counts only: no names, packages, paths or machines). Submitting adds them to the public State of agent exposure.", "", "```json", JSON.stringify(c, null, 1), "```", "", "Your GitHub username shows on this issue; the totals do not identify anyone. Close this tab to share nothing."].join("\n");
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent("Exposure contribution")}&body=${encodeURIComponent(body)}`;
}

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
}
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
    packages, servers, git, models, cost: { prices } };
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

/* ---------------------------------------------------------- 3. work receipts for pull requests --------------------- */

export interface WorkSummary {
  logs: { name: string; outcome: string; calls: number; errors: string[] }[]; calls: number; blocked: number; asked: number; askedThenRan?: number;
  tools: { tool: string; count: number }[]; blockedActions: { tool: string; reason: string }[]; signers: string[]; from?: string; to?: string;
}
/** What an agent did, from its receipt logs, with each log verified (signatures and hash chain). */
export function workSummary(logs: { name: string; entries: ReceiptLogEntry[] }[], trust?: { keys: string[] }): WorkSummary {
  const every = logs.flatMap((l) => l.entries);
  // Decisions are PreToolUse (and MCP/A2A) receipts; PostToolUse receipts only confirm that an action ran.
  const ran = new Set(every.filter((e) => e.receipt.envelope.operation === "PostToolUse").map((e) => String((e.receipt.envelope.context as Record<string, unknown> | undefined)?.toolUse ?? "")).filter(Boolean));
  const all = every.filter((e) => e.receipt.envelope.operation !== "PostToolUse" && e.receipt.envelope.operation !== "Usage");
  const askedList = all.filter((e) => (e.result.flags ?? []).includes("approval-requested"));
  const byTool = new Map<string, number>();
  for (const e of all) byTool.set(e.receipt.envelope.tool, (byTool.get(e.receipt.envelope.tool) ?? 0) + 1);
  const times = all.map((e) => e.receipt.issuedAt).sort();
  const verified = logs.map((l) => { const v = verifyReceiptsWithTrust(l.entries, trust as never); return { name: l.name, outcome: v.outcome, calls: l.entries.filter((e) => e.receipt.envelope.operation !== "PostToolUse" && e.receipt.envelope.operation !== "Usage").length, errors: v.errors.slice(0, 5), signers: v.signers }; });
  return {
    logs: verified.map(({ signers: _s, ...x }) => x), calls: all.length,
    blocked: all.filter((e) => e.receipt.outcome === "deny").length,
    asked: askedList.length, ...(ran.size ? { askedThenRan: askedList.filter((e) => ran.has(String((e.receipt.envelope.context as Record<string, unknown> | undefined)?.toolUse ?? ""))).length } : {}),
    tools: [...byTool].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tool, count]) => ({ tool: sanitizeText(tool, 60), count })),
    blockedActions: all.filter((e) => e.receipt.outcome === "deny").slice(0, 10).map((e) => ({ tool: sanitizeText(e.receipt.envelope.tool, 60), reason: sanitizeText(e.receipt.reason ?? "", 160) })),
    signers: [...new Set(verified.flatMap((v) => v.signers))], ...(times.length ? { from: times[0], to: times[times.length - 1] } : {})
  };
}
const MARK: Record<string, string> = { VERIFIED: "✅ verified", INCOMPLETE: "☑️ intact (signer not pinned)", UNVERIFIABLE: "⚠️ unverifiable", TAMPERED: "❌ tampered" };
/** Markdown for a pull request or a CI job summary. */
export function workSummaryMarkdown(s: WorkSummary): string {
  const md = (x: string) => x.replace(/[|`<>]/g, (c) => `\\${c}`);
  const lines = [`### Agent work receipt`, "",
    `${s.calls} agent action(s)${s.from ? ` between ${s.from.slice(0, 16).replace("T", " ")} and ${s.to!.slice(0, 16).replace("T", " ")} UTC` : ""}: **${s.blocked} blocked**, **${s.asked} sent to a person**${s.askedThenRan !== undefined ? ` (${s.askedThenRan} approved and ran)` : ""}, the rest within the repository rules.`, "",
    `| Log | Actions | Integrity |`, `| --- | --- | --- |`, ...s.logs.map((l) => `| ${md(l.name)} | ${l.calls} | ${MARK[l.outcome] ?? l.outcome} |`), ""];
  if (s.tools.length) lines.push(`Most used: ${s.tools.map((t) => `${md(t.tool)} ×${t.count}`).join(", ")}.`, "");
  if (s.blockedActions.length) lines.push(`Blocked:`, ...s.blockedActions.map((b) => `- ${md(b.tool)}: ${md(b.reason)}`), "");
  if (s.signers.length) lines.push(`Signed by ${s.signers.map((k) => `\`${k.slice(0, 24)}…\``).join(", ")}. Verify yourself: \`npx saktum receipts verify <log>\`.`, "");
  if (s.logs.some((l) => l.outcome === "TAMPERED")) lines.push(`> **A log does not verify:** ${md(s.logs.filter((l) => l.outcome === "TAMPERED").flatMap((l) => l.errors).slice(0, 3).join("; "))}`, "");
  lines.push(`<sub>Self-signed by the developer's key: proves the record was not changed, not who ran the agent. Generated by [Saktum](https://saktum.vercel.app/repos) (open source).</sub>`);
  return lines.join("\n") + "\n";
}

/* ---------------------------------------------------------- 4. maintainer requests --------------------------------- */

/** A polite issue for a server's maintainers: what would let agents use it safely, with the exact change. Never posted
 *  by Saktum; the person reads it and decides. Positive framing; counts, not judgements. */
export function maintainerRequest(server: string, tools: ToolDef[], fixCode: string): { title: string; body: string; worthAsking: boolean } {
  const noAnn = tools.filter((t) => { const a = (t.annotations ?? {}) as Record<string, unknown>; return a.readOnlyHint === undefined && a.destructiveHint === undefined; });
  const noDesc = tools.filter((t) => !(t.description ?? "").trim());
  const params = tools.flatMap((t) => Object.entries(((t.inputSchema as { properties?: Record<string, { description?: string }> } | undefined)?.properties) ?? {}).map(([k, v]) => ({ tool: t.name, k, v })));
  const noParamDesc = params.filter((p) => !(p.v?.description ?? "").trim());
  const cost = contextCost(tools).contextCostTokens;
  const drafts = draftTools(tools);
  const name = sanitizeText(server, 80);
  const asks: string[] = [];
  if (noAnn.length) asks.push(`**Tool annotations** for ${noAnn.length} of ${tools.length} tools (\`readOnlyHint\`, \`destructiveHint\`). Clients and governance tools use them to let agents read freely and ask before changes. Suggested values below, inferred from each tool's name and description: please correct any that are wrong.`);
  if (noDesc.length) asks.push(`**Descriptions** for ${noDesc.length} tool(s): ${noDesc.slice(0, 8).map((t) => `\`${sanitizeText(t.name, 40)}\``).join(", ")}. Agents choose tools by their descriptions.`);
  if (noParamDesc.length) asks.push(`**Parameter descriptions** for ${noParamDesc.length} of ${params.length} parameters (for example \`${sanitizeText(noParamDesc[0]!.tool, 40)}.${sanitizeText(noParamDesc[0]!.k, 40)}\`).`);
  const readOnly = new Set(tools.filter((t) => (t.annotations as { readOnlyHint?: boolean } | undefined)?.readOnlyHint === true).map((t) => t.name));
  const changing = drafts.filter((d) => d.autonomy === "propose" && !readOnly.has(d.name)).map((d) => `\`${sanitizeText(d.name, 40)}\``);
  const body = [`Thank you for ${name}. We use it with AI agents and would like to run it with approvals for changes and free reads.`, "",
    asks.length ? `A few small additions would make that possible for every user:` : `It already declares what each tool does: thank you. Nothing to ask.`, "",
    ...asks.map((a, i) => `${i + 1}. ${a}`), "",
    ...(changing.length ? [`Tools that look like they change things (worth a second look when annotating or documenting): ${changing.slice(0, 12).join(", ")}.`, ""] : []),
    `Context cost today: about ${cost.toLocaleString("en-US")} tokens of tool definitions sent with every agent turn.`, "",
    ...(noAnn.length ? ["<details><summary>Suggested annotations (paste and adjust)</summary>", "", "```", fixCode.trim().slice(0, 6000), "```", "", "</details>", ""] : []),
    `Happy to open a pull request if that helps. You can re-check any time with \`npx saktum check -- <start command>\` (open source, passive: it lists tools and calls none).`].join("\n");
  return { title: noAnn.length ? `Add tool annotations so agents can read freely and ask before changes` : `Small additions for agent use`, body: body + "\n", worthAsking: asks.length > 0 };
}

/* ---------------------------------------------------------- 5. GRC rows --------------------------------------------- */

const csvCell = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@\t]/.test(s) ? `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s; };
/** Evidence mapped to controls as CSV rows for GRC and audit tools (one row per framework control). */
export function grcCsv(frameworks: Framework[], o: { collectedAt?: string; evidence?: Record<string, string>; product?: string } = {}): string {
  const head = ["framework", "control", "requirement", "coverage", "saktum_evidence", "how_to_produce", "evidence_file", "collected_at", "source"];
  const rows = frameworks.flatMap((f) => f.items.map((i) => [f.name, i.ref, i.obligation, i.coverage, i.evidence, i.commands.join("; "), o.evidence?.[i.ref] ?? "", o.collectedAt ?? "", o.product ?? "Saktum"]));
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
