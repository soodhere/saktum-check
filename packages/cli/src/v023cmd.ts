// v0.23 commands: model approvals, the agent registry (with block and unblock), the team view (with a receipts vault),
// saktum check --skill, and the shared collectors that saktum ui reads. Everything is local and file-based: nothing is
// hosted, nothing is sent anywhere unless a webhook is given.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { homedir, hostname } from "node:os";
import type { Command } from "commander";
import { loadOrCreateKey } from "@saktum/sign";
import {
  assessExposure, buildRegistry, checkOperator, checkSkill, configLocations, costOf, exposureLocations, fmtTokens, fmtUsd, isAction, mandateDigest, orgGaps,
  parseClientConfig, parseReceiptLog, parseRepoRules, revocationOf, revokeMandate, sanitizeText, signAgentBlock, signModelApproval, teamView, validApprovals,
  verifyReceiptsWithTrust, cleanModel, SKILL_TEXT_FILE, DEFAULT_REVOCATIONS,
  type AgentBlock, type AgentRow, type ExposureReport, type MachineStatus, type Mandate, type ModelApproval, type RegistryClient, type RegistryLog, type RegistryMandate,
  type RepoRules, type RepoStatus, type SkillReport, type TeamView
} from "@saktum/testkit-core";
import { expandLogs, findRules } from "./v021cmd.js";
import { blocksFile, findSkills, modelApprovalsFile } from "./v022cmd.js";

const collect = (v: string, acc: string[]) => [...acc, v];
const readJson = (f: string): unknown => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined; } catch { return undefined; } };
const writeJson = (f: string, j: unknown) => { mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, JSON.stringify(j, null, 2) + "\n"); };
const repoRoot = (dir: string) => findRules(resolve(dir))?.root ?? resolve(dir);

/* ------------------------------------------------------------------ collectors (CLI and UI) ------------------------ */

/** One repository: its rules, which hooks are wired, and its receipt logs (verified). */
export function repoStatus(dir: string, o: { org?: RepoRules } = {}): { status: RepoStatus; logs: RegistryLog[]; rules?: RepoRules; blocks: AgentBlock[] } {
  const root = resolve(dir), name = sanitizeText(basename(root), 60);
  const rulesFile = join(root, ".saktum", "agents.yml");
  let rules: RepoRules | undefined, state: RepoStatus["rules"] = "missing", rulesError: string | undefined;
  if (existsSync(rulesFile)) { try { rules = parseRepoRules(readFileSync(rulesFile, "utf8")); state = "ok"; } catch (e) { state = "invalid"; rulesError = sanitizeText((e as Error).message, 160); } }
  const has = (f: string, needle: string) => { try { return existsSync(f) && readFileSync(f, "utf8").includes(needle); } catch { return false; } };
  const claudeCode = [".claude/settings.json", ".claude/settings.local.json"].some((f) => has(join(root, f), "hook claude-code"));
  const cursor = has(join(root, ".cursor", "hooks.json"), "hook cursor");
  const gitHooks = ["pre-push", "pre-commit"].filter((h) => has(join(root, ".git", "hooks", h), "Saktum")).length;
  const receiptsDir = join(root, (rules?.receipts ?? ".saktum/receipts/").replace(/^\.\//, ""));
  const logs: RegistryLog[] = [];
  let tampered = 0;
  for (const f of existsSync(receiptsDir) ? expandLogs([receiptsDir]) : []) {
    try { const entries = parseReceiptLog(readFileSync(f, "utf8")); const v = verifyReceiptsWithTrust(entries); const ok = v.outcome !== "TAMPERED"; if (!ok) tampered++;
      logs.push({ path: f, repo: name, entries, verifiedOk: ok }); } catch { tampered++; }
  }
  const prices = { ...(rules?.cost.prices ?? {}), ...(o.org?.cost.prices ?? {}) };
  const rows = buildRegistry({ logs, prices });
  const usage = rows.reduce((a, r) => { for (const [m, u] of Object.entries(r.usage)) { const t = (a[m] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0 }); t.input += u.input; t.output += u.output; t.cacheRead += u.cacheRead; t.cacheWrite += u.cacheWrite; t.messages += u.messages; } return a; }, {} as Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number; messages: number }>);
  const actions = logs.flatMap((l) => l.entries.filter(isAction));
  const times = logs.flatMap((l) => l.entries.map((e) => e.receipt.issuedAt)).sort();
  const costUsd = Object.keys(prices).length && Object.keys(usage).length ? costOf(usage, prices) : undefined;
  const status: RepoStatus = { name, path: root, rules: state, ...(rulesError ? { rulesError } : {}), ...(rules ? { mode: rules.mode } : {}), claudeCode, cursor, gitHooks,
    ...(o.org && rules ? { orgGaps: orgGaps(o.org, rules), orgCompliant: orgGaps(o.org, rules).length === 0 } : {}),
    logs: logs.length, tampered, actions: actions.length, blocked: actions.filter((e) => e.receipt.outcome === "deny").length,
    asked: actions.filter((e) => (e.result.flags ?? []).includes("approval-requested")).length, tokens: rows.reduce((a, r) => a + r.tokens, 0),
    ...(costUsd !== undefined ? { costUsd } : {}), ...(times.length ? { lastActivity: times[times.length - 1] } : {}), models: [...new Set(rows.flatMap((r) => r.models))] };
  const blocks = (Array.isArray(readJson(blocksFile(root))) ? readJson(blocksFile(root)) : []) as AgentBlock[];
  return { status, logs, ...(rules ? { rules } : {}), blocks };
}

/** This machine's agent exposure (the same passive read as saktum exposure). */
export function machineExposure(o: { configs?: string[]; machine?: string; cwd?: string } = {}): ExposureReport {
  const home = homedir(), cwd = o.cwd ?? process.cwd();
  const extra = exposureLocations(home, cwd, process.platform, process.env.APPDATA);
  const files = o.configs?.length ? o.configs.map((file) => ({ client: "configuration", file })) : [...configLocations(home, cwd, process.platform, process.env.APPDATA), ...extra.mcp];
  const servers = files.filter((l) => existsSync(l.file)).flatMap((l) => { try { return parseClientConfig(readFileSync(l.file, "utf8"), l.client, l.file); } catch { return []; } });
  const settings = o.configs?.length ? [] : extra.settings.filter((l) => existsSync(l.file)).flatMap((l) => { try { return [{ ...l, json: JSON.parse(readFileSync(l.file, "utf8").replace(/^﻿/, "")) }]; } catch { return []; } });
  const skills = o.configs?.length ? [] : findSkills(home, cwd);
  return assessExposure({ machine: o.machine ?? hostname(), servers, settings, skills, home });
}
export const machineStatus = (x: ExposureReport): MachineStatus => ({ machine: sanitizeText(x.machine, 60), level: x.level, servers: x.servers.length, governed: x.governed, findings: x.findings.length,
  headline: x.story ?? `${x.findings.length} finding(s)` });
export const clientsOf = (x: ExposureReport): RegistryClient[] => (x.agents ?? []).map((a) => ({ client: a.client, machine: sanitizeText(x.machine, 60), servers: x.servers.filter((s) => s.client === a.client).length,
  governed: x.servers.filter((s) => s.client === a.client && s.governed).length, exposedParts: a.exposed, parts: a.total, headline: `${a.exposed} of ${a.total} parts exposed` }));

/** A mandate file as a registry entry (owner, grants, countersignature, revocation). */
export function mandateEntry(file: string, revocations = DEFAULT_REVOCATIONS()): RegistryMandate | undefined {
  try {
    const m = JSON.parse(readFileSync(file, "utf8")) as Mandate & { model?: { provider: string; model_id: string } };
    if (m.mandateFormat !== "0.1") return undefined;
    const cs = checkOperator(m as never);
    return { file, agentId: m.agent.id, name: m.agent.name, ...(m.owner.name ? { owner: m.owner.name } : {}), ...(m.allow.servers ? { servers: m.allow.servers } : {}), ...(m.allow.tools ? { tools: m.allow.tools } : {}),
      destructive: m.allow.destructive, expires: m.expires, ...(m.model ? { model: `${m.model.provider}/${m.model.model_id}` } : {}),
      countersigned: cs.present ? { present: true, valid: cs.valid, ...(cs.valid && cs.name ? { name: cs.name } : {}) } : { present: false }, revoked: Boolean(revocationOf(m, revocations)) };
  } catch { return undefined; }
}

export interface Gathered { team: TeamView; exposure?: ExposureReport; exposures: ExposureReport[]; org?: RepoRules; logs: RegistryLog[] }
/** Everything the team view, the registry and the UI show, from repositories, receipt logs, mandates and this machine. */
export function gather(o: { repos?: string[]; receipts?: string[]; mandates?: string[]; orgRules?: string; machine?: boolean; configs?: string[]; exposureFiles?: string[]; revocations?: string; now?: Date }): Gathered {
  const org = o.orgRules && existsSync(o.orgRules) ? parseRepoRules(readFileSync(o.orgRules, "utf8")) : undefined;
  const repos = (o.repos?.length ? o.repos : [process.cwd()]).map((d) => repoStatus(repoRoot(d), { ...(org ? { org } : {}) }));
  const extraLogs: RegistryLog[] = expandLogs(o.receipts ?? []).filter((f) => existsSync(f)).flatMap((f) => { try { const entries = parseReceiptLog(readFileSync(f, "utf8")); return [{ path: f, entries, verifiedOk: verifyReceiptsWithTrust(entries).outcome !== "TAMPERED" }]; } catch { return []; } });
  const mandates = (o.mandates ?? []).map((f) => mandateEntry(f, o.revocations)).filter((x): x is RegistryMandate => Boolean(x));
  const exposures: ExposureReport[] = (o.exposureFiles ?? []).flatMap((f) => { try { const j = JSON.parse(readFileSync(f, "utf8")) as ExposureReport; return j.exposureFormat === "0.1" ? [j] : []; } catch { return []; } });
  let exposure: ExposureReport | undefined;
  if (o.machine !== false) { try { exposure = machineExposure({ ...(o.configs?.length ? { configs: o.configs } : {}) }); exposures.unshift(exposure); } catch { /* no configuration readable */ } }
  const prices = { ...Object.assign({}, ...repos.map((r) => r.rules?.cost.prices ?? {})), ...(org?.cost.prices ?? {}) };
  const blocks = Object.fromEntries(repos.map((r) => [r.status.name, r.blocks]));
  const logs = [...repos.flatMap((r) => r.logs), ...extraLogs];
  const agents = buildRegistry({ logs, mandates, clients: exposures.flatMap(clientsOf), blocks, prices, ...(o.now ? { now: o.now } : {}) });
  const team = teamView({ repos: repos.map((r) => r.status), machines: exposures.map(machineStatus), agents, ...(o.now ? { now: o.now } : {}) });
  return { team, ...(exposure ? { exposure } : {}), exposures, ...(org ? { org } : {}), logs };
}

/* ------------------------------------------------------------------ block and unblock ------------------------------ */

export function blockAgent(root: string, agent: string, by: string, reason?: string): AgentBlock {
  const f = blocksFile(root); const list = (Array.isArray(readJson(f)) ? readJson(f) : []) as AgentBlock[];
  const b = signAgentBlock({ agent, by, ...(reason ? { reason } : {}) }, loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined));
  writeJson(f, [...list.filter((x) => x.agent !== b.agent), b]); return b;
}
export function unblockAgent(root: string, agent: string): boolean {
  const f = blocksFile(root); const list = (Array.isArray(readJson(f)) ? readJson(f) : []) as AgentBlock[];
  const rest = list.filter((x) => x.agent !== agent); if (rest.length === list.length) return false; writeJson(f, rest); return true;
}

/* ------------------------------------------------------------------ printing ------------------------------------- */

const pad = (s: string, w: number) => (s.length >= w ? s.slice(0, w - 1) + "…" : s + " ".repeat(w - s.length));
const ago = (iso?: string, now = Date.now()) => { if (!iso) return "never"; const s = Math.max(0, (now - Date.parse(iso)) / 1000); return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
export const costText = (r: { tokens: number; costUsd?: number }) => (r.tokens ? `${fmtTokens(r.tokens)} tok${r.costUsd !== undefined ? ` ${fmtUsd(r.costUsd)}` : ""}` : "-");
export function agentsText(rows: AgentRow[]): string {
  if (!rows.length) return "No agents found. Point saktum agents at repositories (--repos), receipt logs (--receipts) or mandates (--mandates).\n";
  const mark = { high: "✗ high", medium: "! medium", low: "✓ low" } as const;
  const lines = [`${pad("AGENT", 26)}${pad("KIND", 15)}${pad("IDENTITY", 16)}${pad("LAST SEEN", 13)}${pad("ACTIONS", 18)}${pad("COST", 16)}RISK`];
  for (const r of rows) lines.push(`${pad(`${r.name}${r.where[0] ? ` @ ${r.where[0]}` : ""}`, 26)}${pad(r.kind, 15)}${pad(r.identity, 16)}${pad(ago(r.lastSeen), 13)}${pad(r.actions ? `${r.actions} (${r.blocked}✗ ${r.asked}?)` : "-", 18)}${pad(costText(r), 16)}${mark[r.risk]}${r.status !== "active" ? ` [${r.status.toUpperCase()}]` : ""}`
    + `\n${" ".repeat(2)}${sanitizeText(r.riskNote || r.permissions, 110)}${r.models.length ? ` · models: ${r.models.slice(0, 3).join(", ")}` : ""}`);
  return lines.join("\n") + "\n";
}
export function teamText(t: TeamView): string {
  const out = [`Team: ${t.story}`, ""];
  if (t.repos.length) { out.push(`${pad("REPOSITORY", 24)}${pad("RULES", 10)}${pad("HOOKS", 22)}${pad("ACTIONS", 18)}${pad("COST", 16)}INTEGRITY`);
    for (const r of t.repos) out.push(`${pad(r.name, 24)}${pad(r.rules === "ok" ? r.mode ?? "ok" : r.rules, 10)}${pad([r.claudeCode ? "Claude Code" : "", r.cursor ? "Cursor" : "", r.gitHooks ? "git" : ""].filter(Boolean).join(", ") || "none", 22)}${pad(r.actions ? `${r.actions} (${r.blocked}✗ ${r.asked}?)` : "-", 18)}${pad(costText(r), 16)}${r.tampered ? `✗ ${r.tampered} tampered` : r.logs ? "✓ verified" : "-"}`); out.push(""); }
  if (t.machines.length) { out.push("Machines:"); for (const m of t.machines) out.push(`  ${m.level === "high" ? "✗" : m.level === "medium" ? "!" : "✓"} ${m.machine}: ${m.level} exposure, ${m.servers} server(s), ${m.governed} governed. ${m.headline}`); out.push(""); }
  if (t.gaps.length) { out.push("To close:"); for (const g of t.gaps.slice(0, 15)) out.push(`  - ${g}`); out.push(""); }
  out.push(`Agents: ${t.totals.agents} (${t.totals.highRiskAgents} high risk). See them: saktum agents · Open the UI: saktum ui`);
  return out.join("\n") + "\n";
}
export function skillText(r: SkillReport): string {
  const out = [`Skill: ${r.name}  grade ${r.grade} (${r.score}/100) · ${r.files} file(s), ${r.scripts} script(s)`];
  if (r.description) out.push(`  ${r.description}`);
  out.push("", r.findings.length ? "Findings:" : "No findings.");
  for (const f of r.findings) out.push(`  ${f.severity === "high" ? "✗" : f.severity === "medium" ? "!" : "·"} [${f.severity}] ${f.title}${f.file ? ` (${f.file})` : ""}: ${f.detail}\n      Fix: ${f.fix}`);
  const c = r.capabilities; out.push("", "What it can reach:",
    `  network: ${c.network.length ? c.network.join(", ") : "no hosts named"}`, `  runs commands: ${c.shell ? "yes" : "no"}`,
    `  home folders: ${c.files.length ? c.files.join(", ") : "none named"}`, `  credentials from the environment: ${c.env.length ? c.env.join(", ") : "none named"}`,
    `  installs: ${c.installs.length ? c.installs.join(", ") : "none"}`, "", "Static check of the files only: nothing was run. Contents are never printed.");
  return out.join("\n") + "\n";
}
/** Read a skill folder's text files (bounded), for checkSkill. */
export function readSkillFolder(folder: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = []; let bytes = 0;
  const walk = (d: string, depth: number) => { if (depth > 6 || out.length > 400) return;
    for (const n of readdirSync(d)) { if (n === "node_modules" || n === ".git") continue; const p = join(d, n); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (SKILL_TEXT_FILE.test(n) && st.size < 2_000_000 && bytes < 20_000_000) { bytes += st.size; try { out.push({ path: relative(folder, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") }); } catch { /* unreadable */ } } } };
  walk(folder, 0); return out;
}

/* ------------------------------------------------------------------ commands --------------------------------------- */

export function registerV023(program: Command, h: { setExit: (n: number) => void }): void {
  const model = program.command("model").description("Which models coding agents may use: signed approvals for a model change (v0.23)");
  model.command("approve").description("Approve a model (or pattern) for coding agents in this repository, or for one mandated agent; signed with your key")
    .argument("<model>", "model name or pattern, for example claude-sonnet-4-5 or claude-sonnet-*")
    .requiredOption("--by <name>", "who approves").option("--reason <text>", "why")
    .option("--mandate <file>", "approve for this mandated agent (proxy --model) instead of the repository")
    .option("--file <file>", "approvals file (default: .saktum/model-approvals.json in the repository, or ~/.saktum/model-approvals.json with --mandate)")
    .action((m: string, o: { by: string; reason?: string; mandate?: string; file?: string }) => {
      const subject = o.mandate ? `mandate:${mandateDigest(JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate)}` : "repository";
      const file = o.file ?? (o.mandate ? join(homedir(), ".saktum", "model-approvals.json") : modelApprovalsFile(repoRoot(process.cwd())));
      const a = signModelApproval({ model: m, subject, approvedBy: o.by, ...(o.reason ? { reason: o.reason } : {}) }, loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined));
      const list = (Array.isArray(readJson(file)) ? readJson(file) : []) as ModelApproval[];
      writeJson(file, [...list, a]);
      process.stdout.write(`Approved ${a.model} for ${o.mandate ? "the agent in " + basename(o.mandate) : "coding agents in this repository"} (signed, ${a.at.slice(0, 10)}).\nRecorded in ${file}. Commit it with the repository so every machine sees the approval.\n`);
    });
  model.command("list").description("Approved models: the rules file's list, signed approvals, and models seen in receipts")
    .option("--json", "JSON", false)
    .action((o: { json: boolean }) => {
      const root = repoRoot(process.cwd()); const r = repoStatus(root);
      const ap = validApprovals(readJson(modelApprovalsFile(root)));
      const out = { approvedPatterns: r.rules?.models.approved ?? [], unapproved: r.rules?.models.unapproved ?? "off", approvals: ap.valid.map((a) => ({ model: a.model, by: a.approvedBy, at: a.at, ...(a.reason ? { reason: a.reason } : {}) })), invalidApprovals: ap.invalid, seen: r.status.models };
      if (o.json) { process.stdout.write(JSON.stringify(out, null, 2) + "\n"); return; }
      process.stdout.write([`Approved in .saktum/agents.yml: ${out.approvedPatterns.length ? out.approvedPatterns.join(", ") : "(none: no model check)"} · otherwise: ${out.unapproved}`,
        `Signed approvals: ${out.approvals.length ? out.approvals.map((a) => `${a.model} by ${a.by} (${a.at.slice(0, 10)})`).join("; ") : "none"}${ap.invalid ? ` · ${ap.invalid} ignored (signature not valid)` : ""}`,
        `Seen in receipts: ${out.seen.length ? out.seen.join(", ") : "none yet (the Claude Code hook records the model behind each action)"}`].join("\n") + "\n");
    });

  const agents = (program.commands.find((c) => c.name() === "agents") ?? program.command("agents")).description("Agents: the registry (list, block, unblock; v0.23), the inventory and the deployment gate (scan)");
  agents.command("list", { isDefault: true }).description("The agent registry: every agent with owner, identity, permissions, models, last seen, actions, cost and risk (v0.23)")
    .option("--repos <dirs...>", "repositories (default: this one)").option("--receipts <paths...>", "more receipt logs or folders (for example a gateway's)")
    .option("--mandates <files...>", "mandates of agents behind the proxy or gateway").option("--org-rules <file>", "organisation rules (prices and baseline)")
    .option("--no-machine", "leave out this machine's MCP clients").option("--json", "JSON", false)
    .action((o: { repos?: string[]; receipts?: string[]; mandates?: string[]; orgRules?: string; machine: boolean; json: boolean }) => {
      const g = gather({ ...o, orgRules: o.orgRules ?? process.env.SAKTUM_ORG_RULES });
      process.stdout.write(o.json ? JSON.stringify(g.team.agents, null, 2) + "\n" : agentsText(g.team.agents));
    });
  agents.command("block").description("Block a coding agent in this repository (claude-code, cursor, or a generic hook's --agent name), or revoke a mandated agent; signed")
    .argument("[agent]", "claude-code, cursor, a generic agent name, or * for every agent").requiredOption("--by <name>", "who blocks").option("--reason <text>", "why")
    .option("--mandate <file>", "revoke this mandated agent instead (proxy and gateway refuse it)")
    .action((agent: string | undefined, o: { by: string; reason?: string; mandate?: string }) => {
      if (o.mandate) { const m = JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate; revokeMandate(m, `${o.by}${o.reason ? `: ${o.reason}` : ""}`, DEFAULT_REVOCATIONS(), loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined));
        process.stdout.write(`Revoked ${m.agent.name}: the proxy and gateway refuse its calls from now on. Reinstate with: saktum agent reinstate.\n`); return; }
      if (!agent) { process.stdout.write("Name the agent (claude-code, cursor, a generic agent name or *), or give --mandate.\n"); h.setExit(1); return; }
      const root = repoRoot(process.cwd()); const b = blockAgent(root, agent, o.by, o.reason);
      process.stdout.write(`Blocked ${b.agent} in ${basename(root)}: every action it tries here is refused (signed by ${o.by}). Commit .saktum/blocked.json to block it on every machine.\nUnblock: saktum agents unblock ${b.agent}\n`);
    });
  agents.command("unblock").description("Unblock a coding agent in this repository").argument("<agent>")
    .action((agent: string) => { const root = repoRoot(process.cwd()); const ok = unblockAgent(root, agent);
      process.stdout.write(ok ? `Unblocked ${agent} in ${basename(root)}.\n` : `${agent} was not blocked in ${basename(root)}.\n`); });

  const team = program.command("team").description("The team view: repositories, machines and agents in one place, with what to close (v0.23)")
    .option("--repos <dirs...>", "repositories (default: this one)").option("--org-rules <file>", "organisation rules: shows which repositories leave out stricter organisation settings")
    .option("--exposure <files...>", "exposure results from other machines (saktum exposure --out)").option("--receipts <paths...>", "more receipt logs or folders")
    .option("--mandates <files...>", "mandates of agents behind the proxy or gateway").option("--no-machine", "leave out this machine")
    .option("--json", "JSON", false).option("--out <file>", "write the team view as JSON (saktum ui --team reads it)")
    .option("--webhook <url>", "post the one-line story to a Slack or Teams incoming webhook (only this line is sent)")
    .action(async (o: { repos?: string[]; orgRules?: string; exposure?: string[]; receipts?: string[]; mandates?: string[]; machine: boolean; json: boolean; out?: string; webhook?: string }) => {
      const g = gather({ ...o, exposureFiles: o.exposure, orgRules: o.orgRules ?? process.env.SAKTUM_ORG_RULES });
      if (o.out) writeFileSync(o.out, JSON.stringify(g.team, null, 2) + "\n");
      process.stdout.write(o.json ? JSON.stringify(g.team, null, 2) + "\n" : teamText(g.team));
      if (o.webhook) {
        if (!/^https:\/\//i.test(o.webhook)) { process.stderr.write("The webhook must be an https:// URL.\n"); h.setExit(1); return; }
        const text = `Saktum team view: ${g.team.story}${g.team.gaps.length ? ` ${g.team.gaps.length} thing(s) to close.` : ""}`;
        const r = await fetch(o.webhook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(8000) }).catch(() => undefined);
        process.stdout.write(r?.ok ? "Posted the story line to the webhook.\n" : "The webhook did not accept the message.\n");
      }
    });
  team.command("vault").description("Collect every repository's verified receipt logs into one folder (tampered logs are reported, not copied)")
    .argument("<dirs...>", "repositories").requiredOption("--out <dir>", "the vault folder")
    .action((dirs: string[], o: { out: string }) => {
      let copied = 0; const refused: string[] = [];
      for (const d of dirs) { const r = repoStatus(repoRoot(d)); const dest = join(o.out, r.status.name); mkdirSync(dest, { recursive: true });
        for (const l of r.logs) { if (!l.verifiedOk) { refused.push(`${r.status.name}/${basename(l.path)}`); continue; } copyFileSync(l.path, join(dest, basename(l.path))); copied++; } }
      writeFileSync(join(o.out, "VAULT.md"), `# Receipts vault\n\nCollected ${new Date().toISOString()} by saktum team vault: ${copied} verified log(s) from ${dirs.length} repositor${dirs.length === 1 ? "y" : "ies"}.\n${refused.length ? `\nNot copied (do not verify):\n${refused.map((x) => `- ${x}`).join("\n")}\n` : ""}\nVerify again any time: npx saktum receipts verify <log>\n`);
      process.stdout.write(`Vault: ${copied} verified log(s) in ${o.out}.${refused.length ? ` ${refused.length} log(s) did not verify and were not copied: ${refused.slice(0, 5).join(", ")}` : ""}\n`);
      if (refused.length) h.setExit(1);
    });

  program.command("check-skill").description("Grade an agent skill folder: hidden instructions, risky scripts, credentials, look-alike installs, what it can reach (also: saktum check --skill <folder>)")
    .argument("<folder>").option("--json", "JSON", false).option("--fail-on <grade>", "exit 1 at this grade or worse (A-F)")
    .action((folder: string, o: { json: boolean; failOn?: string }) => {
      if (!existsSync(folder) || !statSync(folder).isDirectory()) { process.stdout.write(`${sanitizeText(folder, 120)} is not a folder.\n`); h.setExit(1); return; }
      const r = checkSkill(readSkillFolder(folder), { folder: resolve(folder) });
      process.stdout.write(o.json ? JSON.stringify(r, null, 2) + "\n" : skillText(r));
      if (o.failOn && "ABCDEF".indexOf(r.grade) >= "ABCDEF".indexOf(o.failOn.toUpperCase())) h.setExit(1);
    });
}
export { cleanModel };
