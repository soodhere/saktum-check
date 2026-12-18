// Agent exposure: a passive assessment of every agent client on a machine (reads configuration only, starts nothing),
// merged across machines into one organisation report. Moved out of v021.ts in v0.24 (code by domain); v021.ts re-exports it.
import { sanitizeText } from "./safe.js";
import { findSecret } from "./guards.js";
import { lookalikeOf } from "./v018.js";
import { redactCommand, redactUrl } from "./redact.js";
import type { ConfiguredServer } from "./scanconfig.js";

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
      // v0.26: Gemini CLI (mcpServers in its settings) and Codex CLI (TOML; read with parseCodexToml).
      { client: "Gemini CLI", file: `${home}${sep}.gemini${sep}settings.json` },
      { client: "Gemini CLI (project)", file: `${cwd}${sep}.gemini${sep}settings.json` },
      { client: "Codex", file: `${home}${sep}.codex${sep}config.toml` },
      { client: "Codex (project)", file: `${cwd}${sep}.codex${sep}config.toml` },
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

