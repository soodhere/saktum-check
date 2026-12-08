// v0.21: the agent exposure assessment as one printable page for a security lead or CISO. Plain words first; every
// value is escaped; secrets are never in the input (counted only). Optional partner branding ("prepared by").
import type { OrgExposure } from "@saktum/testkit-core";
import { esc, page } from "./passport.js";

const LEVEL: Record<string, { word: string; colour: string }> = { high: { word: "High", colour: "#c62828" }, medium: { word: "Medium", colour: "#b7791f" }, low: { word: "Low", colour: "#2e7d32" } };
const SEV: Record<string, string> = { high: "deny", medium: "err", low: "ok" };

export interface RepoActivity { name: string; summary: { calls: number; blocked: number; asked: number; askedThenRan?: number; logs: { outcome: string }[] } }
const PART_COLOUR: Record<string, string> = { exposed: "#c62828", ok: "#2e7d32", none: "#9e9e9e" };
/** v0.22: each agent client as seven parts, exposed ones in red, with one headline number. */
function agentMapHtml(x: OrgExposure): string {
  if (!x.agents?.length) return "";
  const rows = x.agents.map((a) => `<div style="margin:14px 0"><b>${esc(a.client)}</b> <span class="step ${a.exposed ? "deny" : "ok"}">${a.exposed} of ${a.total} parts exposed</span>
<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${a.parts.map((p) => `<div title="${esc(p.why)}" style="flex:1 1 110px;min-width:100px;border:2px solid ${PART_COLOUR[p.status]};border-radius:10px;padding:8px;opacity:${p.status === "none" ? 0.55 : 1}">
<b style="color:${PART_COLOUR[p.status]}">${p.status === "exposed" ? "\u2717" : p.status === "ok" ? "\u2713" : "\u2013"} ${esc(p.part)}</b><br><small>${esc(p.why)}</small></div>`).join("")}</div></div>`).join("");
  return `<div class="card"><h2>Each agent, part by part</h2>${rows}<small>Red: reached through something nothing checks. Green: present and governed. Grey: not found. Parts: inputs (untrusted content), instructions (skills, project servers), tools (commands, money), data (private data), outside (sending data out), keys (credentials in configuration), supply (how servers are installed).</small></div>`;
}
function activityHtml(acts?: RepoActivity[]): string {
  if (!acts?.length) return "";
  const rows = acts.map((a) => `<tr><td><b>${esc(a.name)}</b></td><td>${a.summary.calls}</td><td>${a.summary.blocked}</td><td>${a.summary.asked}${a.summary.askedThenRan !== undefined ? ` (${a.summary.askedThenRan} approved and ran)` : ""}</td><td>${esc([...new Set(a.summary.logs.map((l) => l.outcome))].join(", ") || "—")}</td></tr>`).join("");
  return `<div class="card"><h2>Coding-agent activity</h2><div class="wrap"><table><tr><th>Repository</th><th>Agent actions</th><th>Blocked</th><th>Sent to a person</th><th>Receipt integrity</th></tr>${rows}</table></div><small>From each repository's signed receipts (saktum receipts pr-summary shows the detail).</small></div>`;
}

export function renderExposure(x: OrgExposure, o: { org?: string; brand?: string; contact?: string; activity?: RepoActivity[] } = {}): string {
  const org = o.org ?? "Your organisation";
  const lv = LEVEL[x.level]!;
  const high = x.findings.filter((f) => f.severity === "high");
  const risky = x.servers.filter((s) => !s.governed && s.capabilities.some((c) => ["runs commands", "money", "sends out", "private data"].includes(c))).length;
  const summary = [
    `Agents on ${x.machines} machine${x.machines === 1 ? "" : "s"} can reach ${x.servers.length} MCP server${x.servers.length === 1 ? "" : "s"}; ${x.governedShare}% of server connections run through a governance layer.`,
    risky ? `${risky} server${risky === 1 ? "" : "s"} that can likely run commands, move money, send messages or read private data are used with no rule, approval or record.` : "No server with risky capabilities was found outside governance.",
    high.length ? `The most urgent: ${[...new Set(high.map((f) => f.title.replace(/^[^:]+: /, "").toLowerCase()))].slice(0, 2).join("; ")}.` : "No high-severity exposure was found."
  ];
  const findings = x.findings.map((f) => `<tr><td><span class="step ${SEV[f.severity]}">${esc(f.severity)}</span></td><td><b>${esc(f.title)}</b><br><small>${esc(f.meaning)}</small>
<details><summary><small>${f.items.length} item(s)${x.machines > 1 ? ` on ${f.machines} machine(s)` : ""}</small></summary><ul>${f.items.slice(0, 30).map((i) => `<li><code>${esc(i)}</code></li>`).join("")}</ul></details></td><td>${esc(f.fix)}</td></tr>`).join("");
  const servers = x.servers.slice(0, 200).map((s) => `<tr><td><b>${esc(s.name)}</b>${s.package ? `<br><small>${esc(s.package)}</small>` : ""}</td><td>${esc(s.clients.join(", "))}</td><td>${s.machines}</td><td>${esc(s.launch)}${s.pinned === false ? " · <b>not pinned</b>" : s.pinned ? " · pinned" : ""}</td><td>${s.governed ? "✓ governed" : "—"}</td><td>${esc(s.capabilities.join(", ") || "—")}</td><td>${s.secretsInConfig ? `<b>${s.secretsInConfig}</b>` : "0"}</td></tr>`).join("");
  const steps = [
    ...(x.findings.some((f) => f.id === "EXP-UNGOVERNED" || f.id === "EXP-TRIFECTA") ? ["Put risky servers behind governance in minutes: <code>npx saktum setup</code> on each machine (backup and undo included), or one central gateway (<code>saktum gateway serve</code>)."] : []),
    ...(x.findings.some((f) => f.id === "EXP-BYPASS" || f.id === "EXP-SHELL" || f.id === "EXP-NO-RULES") ? ["Give coding agents shared rules per repository: <code>npx saktum rules init</code> (blocks force pushes, data deletion and secret leaks; asks before deploys)."] : []),
    ...(x.findings.some((f) => f.id === "EXP-SECRETS") ? ["Move credentials out of configuration files into environment variables or the system keychain."] : []),
    ...(x.findings.some((f) => f.id === "EXP-UNPINNED" || f.id === "EXP-LOOKALIKE") ? ["Pin every server to an exact version and confirm each package's publisher."] : []),
    "Look deeper: <code>npx saktum scan-config --yes</code> reads each server's real tool definitions (trust grade, context cost, duplicates); then re-run this assessment to show the change."
  ];
  const body = `<div class="card"><small>AGENT EXPOSURE ASSESSMENT${o.brand ? ` · PREPARED BY ${esc(o.brand.toUpperCase())}` : ""}</small><h1>${esc(org)}</h1>
<div class="top" style="margin-top:12px"><div class="seal" style="background:${lv.colour}">${esc(lv.word[0])}</div><div><b style="font-size:20px">Exposure: ${esc(lv.word)}</b> <small>(${x.score}/100, higher is more exposed)</small><br><small>${esc(x.generatedAt.slice(0, 10))} · passive: configuration files were read; no server was started and no tool was called</small></div></div>
${x.story ? `<p style="font-size:17px"><b>${esc(x.story)}</b></p>` : ""}<p>${summary.map(esc).join(" ")}</p></div>
<div class="grid" style="margin-bottom:16px"><div class="kv"><small>Machines</small><b>${x.machines}</b></div><div class="kv"><small>MCP servers</small><b>${x.servers.length}</b></div><div class="kv"><small>Governed</small><b>${x.governedShare}%</b></div><div class="kv"><small>High-severity findings</small><b>${high.length}</b></div><div class="kv"><small>Machines with coding-agent rules</small><b>${x.codingAgentRules} of ${x.machines}</b></div></div>
${agentMapHtml(x)}${activityHtml(o.activity)}<div class="card"><h2>What we found</h2>${findings ? `<div class="wrap"><table><tr><th>Severity</th><th>Finding</th><th>Fix</th></tr>${findings}</table></div>` : "<p>Nothing to report: every server is governed and no exposure was found.</p>"}</div>
<div class="card"><h2>What to do this week</h2><ol>${steps.map((s) => `<li>${s}</li>`).join("")}</ol></div>
<div class="card"><h2>Inventory</h2><div class="wrap"><table><tr><th>Server</th><th>Clients</th><th>Machines</th><th>Launch</th><th>Governed</th><th>Likely capabilities</th><th>Credentials in config</th></tr>${servers}</table></div>
<small>Capabilities are a guess from each server's name and package, for exposure only; the deep check reads real tool definitions. Command lines are redacted and credential values are never collected.</small></div>
${x.machines > 1 ? `<div class="card"><h2>Machines</h2><div class="wrap"><table><tr><th>Machine</th><th>Exposure</th></tr>${x.machineLevels.map((m) => `<tr><td>${esc(m.machine)}</td><td>${esc(LEVEL[m.level]?.word ?? m.level)} (${m.score})</td></tr>`).join("")}</table></div></div>` : ""}
<div class="card"><h2>How this was produced</h2><p class="muted">Saktum (open source, Apache-2.0) read the agent configuration files on each machine: Claude Desktop, Claude Code, Cursor, VS Code and Windsurf. It started nothing, called nothing and sent nothing anywhere: the report was built on the machine${x.machines > 1 ? "s and merged locally" : ""}. It does not assess the servers' code or the agents' prompts. Want to compare with others? <code>saktum exposure --contribute</code> adds anonymous totals (counts only) to the public <a href="https://soodhere.github.io/saktum-index/exposure/">State of agent exposure</a>. Made with <a href="https://saktum.vercel.app/assess">Saktum</a>.${o.brand ? ` Prepared by ${esc(o.brand)}${o.contact ? ` (${esc(o.contact)})` : ""}.` : ""}</p></div>`;
  return page(`Agent exposure assessment: ${org}`, body);
}
