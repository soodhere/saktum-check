// v0.19: saktum setup. One guided command from "I have an MCP client" to "my agent is governed": find the client's
// MCP servers, ask three questions, create keys and a mandate from what the tools actually do, and rewire the
// client to go through Saktum (with a backup, and --undo to restore it).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { loadOrCreateKey } from "@saktum/sign";
import { configLocations, createMandate, draftTools, parseClientConfig, ENGINE_VERSION, type ConfiguredServer } from "@saktum/testkit-core";
import { connect } from "@saktum/transports";

export type Approval = "changes" | "none";
export interface SetupOptions { config?: string[]; server?: string; agentName?: string; ownerName?: string; approval?: Approval; dir?: string; yes?: boolean; dryRun?: boolean; launcher?: string[] }
type IO = { ask: (q: string) => Promise<string>; out: (s: string) => void };

const isGoverned = (s: ConfiguredServer) => [s.command ?? "", ...(s.args ?? [])].join(" ").includes(" proxy ") && [s.command ?? "", ...(s.args ?? [])].join(" ").includes("saktum");
function block(j: Record<string, unknown>) { return (j.mcpServers ?? j.servers ?? (j.mcp as Record<string, unknown> | undefined)?.servers) as Record<string, Record<string, unknown>> | undefined; }

export async function runSetup(o: SetupOptions, io: IO): Promise<number> {
  const files = (o.config?.length ? o.config.map((f) => ({ client: "configuration", file: f })) : configLocations(homedir(), process.cwd(), process.platform, process.env.APPDATA)).filter((c) => existsSync(c.file));
  const servers = files.flatMap((c) => parseClientConfig(readFileSync(c.file, "utf8"), c.client, c.file)).filter((s) => !s.disabled && !isGoverned(s));
  if (!servers.length) { io.out("No ungoverned MCP servers found in your client configuration. Add a server to Claude Desktop, Cursor or VS Code first, or pass --config <file>.\n"); return 1; }
  // 1. Which server
  let pick = o.server ? servers.find((s) => s.name === o.server) : undefined;
  if (o.server && !pick) { io.out(`No ungoverned server named "${o.server}" was found (it may already be governed by Saktum). Servers available: ${servers.map((s) => s.name).join(", ")}.\n`); return 1; }
  if (!pick) {
    if (o.yes && servers.length > 1) { io.out(`Several servers found; choose one with --server (${servers.map((s) => s.name).join(", ")}).\n`); return 1; }
    if (servers.length === 1) pick = servers[0];
    else { io.out("MCP servers found:\n" + servers.map((s, i) => `  ${i + 1}. ${s.name}  (${s.client})`).join("\n") + "\n");
      const a = Number(await io.ask("Which server should Saktum govern? Number: ")); pick = servers[a - 1]; }
  }
  if (!pick) { io.out("No server chosen.\n"); return 1; }
  // 2. Agent name and 3. what needs approval
  const agentName = o.agentName ?? (o.yes ? `${pick.name}-agent` : ((await io.ask(`Name for this agent [${pick.name}-agent]: `)).trim() || `${pick.name}-agent`));
  let approval = o.approval;
  if (!approval) approval = o.yes ? "changes" : ((await io.ask("Which actions should wait for a person's approval?\n  1. Anything that changes data (recommended)\n  2. None: allow everything the tools offer, refuse destructive tools\nChoice [1]: ")).trim() === "2" ? "none" : "changes");
  // Inspect the tools, so the mandate is drafted from what the server actually does
  const target = pick.url ? [...(o.launcher ?? ["npx", "-y", `saktum@${ENGINE_VERSION}`]), "bridge", pick.url] : [pick.command!, ...(pick.args ?? [])];
  io.out(`Inspecting ${pick.name}...\n`);
  let names: string[] = []; let reads = 0, changes = 0, destructive = 0;
  try {
    const s = await connect(pick.url ? { kind: "http", url: pick.url, headers: pick.headers } as never : { kind: "stdio", command: pick.command!, args: pick.args ?? [], env: pick.env } as never);
    try { const tools = await s.listTools(); names = tools.map((t) => t.name);
      // Risk tiers: R0 reads only; the highest tier can destroy; anything between changes data.
      for (const d of draftTools(tools)) { const n = Number(d.tier.replace(/\D/g, "")); if (n === 0) reads++; else if (n >= 3) destructive++; else changes++; } }
    finally { await s.close(); }
  } catch (e) { io.out(`Could not start ${pick.name}: ${(e as Error).message}. Try saktum doctor -- ${target.join(" ")}\n`); return 1; }
  // Keys, mandate and files
  const dir = o.dir ?? join(homedir(), ".saktum", "agents", agentName.replace(/[^a-zA-Z0-9_.-]/g, "-"));
  const p = { owner: join(dir, "owner-key.json"), agent: join(dir, "agent-key.json"), mandate: join(dir, "agent-mandate.json"), receipts: join(dir, "receipts.jsonl"), approvals: join(dir, "approvals.json") };
  const launcher = o.launcher ?? ["npx", "-y", `saktum@${ENGINE_VERSION}`];
  const proxyArgs = ["proxy", "--mandate", p.mandate, "--agent-key", p.agent, "--enforce", "--receipts", p.receipts, "--approvals", p.approvals, "--", ...target];
  if (o.dryRun) { io.out(`Dry run. Would create keys and a mandate in ${dir} and change "${pick.name}" in ${pick.file} to run:\n  ${[...launcher, ...proxyArgs].join(" ")}\n`); return 0; }
  mkdirSync(dir, { recursive: true });
  const owner = loadOrCreateKey(p.owner), agent = loadOrCreateKey(p.agent);
  const expires = new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);
  const m = createMandate({ agentId: agent.kid, agentName, ownerName: o.ownerName, purpose: `Use the ${pick.name} MCP server`, tools: names, destructive: approval === "changes", expires, autonomy: approval === "changes" ? "propose" : "act" } as never, owner);
  writeFileSync(p.mandate, JSON.stringify(m, null, 2) + "\n");
  // Rewire the client, keeping a backup
  const raw = readFileSync(pick.file, "utf8"); const j = JSON.parse(raw.replace(/^\uFEFF/, "")) as Record<string, unknown>;
  // Claude Code project (local-scope) servers live under projects[<folder>].mcpServers.
  const b = (pick.scope ? ((j.projects as Record<string, { mcpServers?: Record<string, Record<string, unknown>> }>)[pick.scope]?.mcpServers) : block(j))!;
  const key = Object.keys(b).find((k) => k === pick!.name) ?? pick.name; const entry = b[key]!;
  const backup = `${pick.file}.saktum-backup-${Date.now()}`; copyFileSync(pick.file, backup);
  const next: Record<string, unknown> = { ...entry, command: launcher[0], args: [...launcher.slice(1), ...proxyArgs] };
  delete next.url; delete next.serverUrl; delete next.type; if (pick.url && entry.headers) delete next.headers;
  b[key] = next; writeFileSync(pick.file, JSON.stringify(j, null, 2) + "\n");
  io.out(`\n\u2713 ${pick.name} is now governed by Saktum (${names.length} tools: ${reads} read, ${changes} change data, ${destructive} destructive).\n` +
    `  ${approval === "changes" ? "Reading is free; anything that changes data waits for your approval." : "Tools run within the mandate; destructive tools are refused."}\n` +
    `  Keys, mandate and receipts: ${dir}\n  Client configuration updated: ${pick.file} (backup: ${basename(backup)})\n\n` +
    `Next: restart your MCP client, then watch and approve in the console:\n  ${launcher.join(" ")} console --receipts "${p.receipts}" --approvals "${p.approvals}" --mandate "${p.mandate}" --key "${p.owner}"\n` +
    `To undo: ${launcher.join(" ")} setup --undo "${pick.file}"\n`);
  return 0;
}

/** Restore the most recent backup made by setup. */
export function undoSetup(file: string, io: IO): number {
  const d = dirname(file), b = basename(file);
  const backups = readdirSync(d).filter((f) => f.startsWith(`${b}.saktum-backup-`)).sort();
  if (!backups.length) { io.out(`No Saktum backup found for ${file}.\n`); return 1; }
  copyFileSync(join(d, backups[backups.length - 1]!), file); io.out(`\u2713 Restored ${file} from ${backups[backups.length - 1]}. Restart your MCP client.\n`); return 0;
}
