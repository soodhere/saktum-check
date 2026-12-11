// v0.23: saktum ui, a light local UI for demos and daily use: live agent decisions, the agent registry with approvals
// and one-click block, the exposure map of this machine, and the team view. It reads the same files as the commands
// (repositories' rules and receipts, mandates, approvals, exposure) and serves one page on 127.0.0.1. Nothing is hosted
// and nothing leaves the machine. Actions (approve, block, unblock, revoke) need the access token printed at start.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { randomBytes } from "node:crypto";
import type { Command } from "commander";
import { loadOrCreateKey, type SigningKey } from "@saktum/sign";
import {
  approvalsRequired, approveAction, isAction, listPending, revokeMandate, sanitizeText, DEFAULT_REVOCATIONS, ENGINE_VERSION,
  type AgentRow, type ExposureReport, type Mandate, type TeamView, type TokenUsage
} from "@saktum/testkit-core";
import { blockAgent, gather, unblockAgent } from "./v023cmd.js";

export interface UiOptions {
  repos: string[]; receipts: string[]; mandates: string[]; approvals: string[]; orgRules?: string; exposure: string[]; configs: string[]; machine: boolean;
  key?: SigningKey; by: string; port: number; token?: string; revocations?: string; demo?: { title: string; note: string; stop?: () => void };
}
export interface LiveEvent { id: string; at: string; agent: string; where: string; tool: string; kind: "allowed" | "blocked" | "asked" | "would-block" | "usage"; reason: string; rule?: string; model?: string; verified: boolean; seq: number; tokens?: number }
export interface UiState {
  version: string; generatedAt: string; demo?: { title: string; note: string }; team: TeamView; exposure?: Pick<ExposureReport, "machine" | "level" | "score" | "story" | "agents" | "findings" | "servers" | "governed">;
  pending: { set: number; id: string; agent: string; tool: string; action?: string; reason: string; at?: string; approvals: number; required: number }[];
  live: LiveEvent[]; canApprove: boolean; integrity: { logs: number; tampered: number };
}

export function buildUiState(o: UiOptions, cache: { exposure?: { at: number; x?: ExposureReport } } = {}): UiState {
  const now = Date.now();
  // Reading every client configuration is cheap but not free: refresh this machine's exposure every 20 seconds.
  const fresh = !cache.exposure || now - cache.exposure.at > 20_000;
  const g = gather({ repos: o.repos, receipts: o.receipts, mandates: o.mandates, ...(o.orgRules ? { orgRules: o.orgRules } : {}), exposureFiles: o.exposure,
    configs: o.configs, machine: o.machine && fresh, ...(o.revocations ? { revocations: o.revocations } : {}) });
  if (o.machine && fresh) cache.exposure = { at: now, ...(g.exposure ? { x: g.exposure } : {}) };
  // This machine first; otherwise the first exposure result given (--exposure), so the map is never empty when one exists.
  const exposure = g.exposure ?? cache.exposure?.x ?? g.exposures[0];
  if (o.machine && !fresh && cache.exposure?.x && !g.team.machines.some((m) => m.machine === cache.exposure!.x!.machine)) {
    // Keep the cached machine in the team view between refreshes.
    const x = cache.exposure.x; g.team.machines.unshift({ machine: x.machine, level: x.level, servers: x.servers.length, governed: x.governed, findings: x.findings.length, headline: x.story ?? "" });
    g.team.totals.machines = g.team.machines.length; g.team.totals.highExposureMachines = g.team.machines.filter((m) => m.level === "high").length;
  }
  const names = new Map(g.team.agents.map((a) => [a.id, a.name]));
  const live: LiveEvent[] = [];
  for (const l of g.logs) for (const e of l.entries) {
    const env = e.receipt.envelope; if (env.operation === "PostToolUse") continue;
    const ctx = (env.context ?? {}) as Record<string, unknown>;
    const agent = env.protocol === "agent-tool" ? sanitizeText(env.target.service, 40) : names.get(`mandate:${env.caller.agent}`) ?? sanitizeText(env.caller.agent ?? "agent", 40);
    const where = env.protocol === "agent-tool" ? (l.repo ?? "") : sanitizeText(env.target.service, 40);
    if (env.operation === "Usage") {
      const u = (ctx.usage ?? {}) as Record<string, TokenUsage>; const tokens = Object.values(u).reduce((a, x) => a + (x?.input ?? 0) + (x?.output ?? 0) + (x?.cacheRead ?? 0) + (x?.cacheWrite ?? 0), 0);
      live.push({ id: e.entryHash, at: e.receipt.issuedAt, agent, where, tool: "session", kind: "usage", reason: sanitizeText(e.receipt.reason ?? "", 200), verified: l.verifiedOk, seq: e.seq, tokens }); continue;
    }
    if (!isAction(e)) continue;
    const fl = e.result.flags ?? [];
    const kind = fl.includes("approval-requested") || e.result.code === "approval-needed" ? "asked" : e.receipt.outcome === "deny" ? "blocked" : fl.includes("would-deny") ? "would-block" : "allowed";
    live.push({ id: e.entryHash, at: e.receipt.issuedAt, agent, where, tool: sanitizeText(env.tool, 80), kind, reason: sanitizeText(e.receipt.reason ?? "", 220),
      ...(typeof ctx.rule === "string" ? { rule: sanitizeText(ctx.rule, 80) } : e.result.code && e.result.code !== "ok" ? { rule: sanitizeText(e.result.code, 40) } : {}),
      ...(typeof ctx.model === "string" ? { model: sanitizeText(ctx.model, 60) } : {}), verified: l.verifiedOk, seq: e.seq });
  }
  live.sort((a, b) => b.at.localeCompare(a.at) || b.seq - a.seq);
  const mandates = o.mandates.map((f) => { try { return JSON.parse(readFileSync(f, "utf8")) as Mandate; } catch { return undefined; } });
  const pending = o.approvals.flatMap((file, set) => { const m = mandates[set]; if (!m || !existsSync(file)) return [];
    const required = approvalsRequired(m);
    return listPending(file, required).map((p) => ({ set, id: p.id, agent: sanitizeText(p.agent, 60), tool: sanitizeText(p.tool, 80), ...(p.action ? { action: sanitizeText(p.action, 200) } : {}), reason: sanitizeText(p.reason, 220), ...((p as { at?: string }).at ? { at: (p as { at?: string }).at } : {}), approvals: p.approvals, required })); });
  return { version: ENGINE_VERSION, generatedAt: new Date().toISOString(), ...(o.demo ? { demo: { title: o.demo.title, note: o.demo.note } } : {}), team: g.team,
    ...(exposure ? { exposure: { machine: exposure.machine, level: exposure.level, score: exposure.score, story: exposure.story, agents: exposure.agents, findings: exposure.findings, servers: exposure.servers, governed: exposure.governed } } : {}),
    pending, live: live.slice(0, 80), canApprove: Boolean(o.key), integrity: { logs: g.logs.length, tampered: g.logs.filter((l) => !l.verifiedOk).length } };
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let b = ""; for await (const c of req) { b += c; if (b.length > 10_000) throw new Error("too large"); }
  const j = JSON.parse(b || "{}"); if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("not an object"); return j as Record<string, unknown>;
}

export function startUi(o: UiOptions): Promise<ReturnType<typeof createServer>> {
  const cache: { exposure?: { at: number; x?: ExposureReport } } = {};
  let last: UiState | undefined, lastAt = 0;
  const state = () => { if (!last || Date.now() - lastAt > 900) { last = buildUiState(o, cache); lastAt = Date.now(); } return last; };
  const json = (res: ServerResponse, code: number, j: unknown) => res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(j));
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://localhost");
    if (u.pathname.startsWith("/api/")) {
      if (o.token && req.headers["x-saktum-token"] !== o.token) return json(res, 401, { error: "access token required (open the link saktum ui printed)" });
      try {
        if (u.pathname === "/api/state" && req.method === "GET") return json(res, 200, state());
        if (req.method !== "POST") return json(res, 405, { error: "method" });
        const b = await body(req); last = undefined;
        if (u.pathname === "/api/approve") {
          if (!o.key) return json(res, 400, { error: "start saktum ui with --key <the owner's or an approver's key> to approve" });
          const set = Number(b.set ?? 0), file = o.approvals[set], mf = o.mandates[set];
          if (!file || !mf) return json(res, 400, { error: "unknown approval inbox" });
          approveAction(JSON.parse(readFileSync(mf, "utf8")) as Mandate, String(b.id ?? ""), o.key, 60, file);
          return json(res, 200, { ok: true, message: "Approved and signed. The agent can retry the same action once within 60 minutes." });
        }
        const row = state().team.agents.find((a) => a.id === String(b.agent ?? "")) as AgentRow | undefined;
        if (!row) return json(res, 404, { error: "unknown agent" });
        const reason = b.reason ? sanitizeText(String(b.reason), 200) : undefined;
        if (u.pathname === "/api/block" || u.pathname === "/api/unblock") {
          if (row.kind === "coding-agent") {
            const repo = state().team.repos.find((r) => r.name === row.where[0]); if (!repo) return json(res, 404, { error: "repository not found" });
            if (u.pathname === "/api/block") { blockAgent(repo.path, row.name, o.by, reason ?? "blocked from saktum ui"); last = undefined; return json(res, 200, { ok: true, message: `${row.name} is blocked in ${repo.name}: every action it tries there is refused. Signed by ${o.by}.` }); }
            unblockAgent(repo.path, row.name); last = undefined; return json(res, 200, { ok: true, message: `${row.name} is unblocked in ${repo.name}.` });
          }
          if (row.kind === "mandated-agent" && u.pathname === "/api/block") {
            const id = row.id.replace(/^mandate:/, ""); const f = o.mandates.find((x) => { try { return (JSON.parse(readFileSync(x, "utf8")) as Mandate).agent.id === id; } catch { return false; } });
            if (!f) return json(res, 400, { error: "no mandate file for this agent" });
            revokeMandate(JSON.parse(readFileSync(f, "utf8")) as Mandate, `${o.by}: ${reason ?? "revoked from saktum ui"}`, o.revocations ?? DEFAULT_REVOCATIONS(), o.key ?? loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined));
            last = undefined; return json(res, 200, { ok: true, message: `${row.name}'s mandate is revoked: the proxy and gateway refuse its calls. Reinstating needs a signed reinstatement (saktum agent reinstate).` });
          }
          return json(res, 400, { error: row.kind === "mcp-client" ? "an MCP client is configured on a machine; govern its servers with saktum setup instead" : "reinstating a revoked mandate needs a signed reinstatement: saktum agent reinstate" });
        }
        return json(res, 404, { error: "not found" });
      } catch (e) { return json(res, 400, { error: sanitizeText((e as Error).message, 200) }); }
    }
    if (u.pathname !== "/" && u.pathname !== "/index.html") { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'" }).end(PAGE);
  });
  return new Promise((ok) => srv.listen(o.port, "127.0.0.1", () => ok(srv)));
}

/* ------------------------------------------------------------------ command ---------------------------------------- */

const collect = (v: string, acc: string[]) => [...acc, v];
export function registerUi(program: Command, h: { setExit: (n: number) => void }): void {
  program.command("ui").description("Open the local Saktum UI: live agent decisions, agents and approvals (block in one click), this machine's exposure map, and the team view (v0.23). --demo shows it with sample data")
    .option("--repos <dirs...>", "repositories to show (default: this one)").option("--receipts <paths...>", "more receipt logs or folders (for example a gateway's)")
    .option("--mandates <files...>", "mandates of agents behind the proxy or gateway").option("--approvals <file>", "approval inbox for the mandate at the same position (repeatable)", collect, [] as string[])
    .option("--key <file>", "the owner's or an approver's key, to approve from the UI").option("--org-rules <file>", "organisation rules (prices and baseline)")
    .option("--exposure <files...>", "exposure results from other machines").option("--config <file>", "an MCP configuration to assess instead of this machine's (repeatable)", collect, [] as string[])
    .option("--no-machine", "leave out this machine's exposure").option("--by <name>", "your name, recorded in signed blocks", userInfo().username)
    .option("--port <n>", "port", "4319").option("--no-token", "serve without an access token (not recommended on shared machines)")
    .option("--demo", "sample repositories, agents and a simulated coding agent in a temporary folder, for a demo (your files are not touched)", false)
    .action(async (o: { repos?: string[]; receipts?: string[]; mandates?: string[]; approvals: string[]; key?: string; orgRules?: string; exposure?: string[]; config: string[]; machine: boolean; by: string; port: string; token: boolean; demo: boolean }) => {
      const token = o.token === false ? undefined : randomBytes(18).toString("base64url");
      let opts: UiOptions = { repos: o.repos ?? [], receipts: o.receipts ?? [], mandates: o.mandates ?? [], approvals: o.approvals, ...(o.orgRules ?? process.env.SAKTUM_ORG_RULES ? { orgRules: o.orgRules ?? process.env.SAKTUM_ORG_RULES } : {}),
        exposure: o.exposure ?? [], configs: o.config, machine: o.machine, ...(o.key ? { key: loadOrCreateKey(o.key) } : {}), by: sanitizeText(o.by, 60) || "you", port: Number(o.port), ...(token ? { token } : {}) };
      if (o.demo) { const { startDemo } = await import("./uidemo.js"); opts = { ...opts, ...(await startDemo()), port: Number(o.port), ...(token ? { token } : {}) }; }
      try { await startUi(opts); } catch (e) { process.stderr.write(`Could not start the UI on port ${o.port}: ${sanitizeText((e as Error).message, 160)}. Try --port 4320.\n`); h.setExit(1); return; }
      const url = `http://127.0.0.1:${o.port}/${token ? `#token=${token}` : ""}`;
      process.stdout.write(`Saktum UI${o.demo ? " (demo: sample data in a temporary folder)" : ""}: ${url}\nOpen it in your browser. Local only: it listens on 127.0.0.1 and nothing leaves this machine. Press Ctrl+C to stop.\n`);
      const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
      if (process.env.SAKTUM_NO_OPEN !== "1") { try { const { spawn } = await import("node:child_process"); spawn(opener, [process.platform === "win32" ? `""` : "", url].filter(Boolean), { shell: process.platform === "win32", stdio: "ignore", detached: true }).on("error", () => undefined).unref(); } catch { /* print only */ } }
      const stop = () => { opts.demo?.stop?.(); process.exit(0); };
      process.on("SIGINT", stop); process.on("SIGTERM", stop);
      await new Promise(() => undefined);
    });
}

/* ------------------------------------------------------------------ the page --------------------------------------- */

const PAGE = String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Saktum</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 30 30'%3E%3Ccircle cx='15' cy='15' r='13' fill='none' stroke='%235b3fd1' stroke-width='3'/%3E%3Cpath d='M9 15.5l4 4 8-9' fill='none' stroke='%235b3fd1' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E">
<style>
:root{--bg:#f7f6fb;--card:#fff;--ink:#16151d;--ink2:#5b596e;--ink3:#8a889c;--line:#e6e4ee;--acc:#5b3fd1;--acc2:#efeafd;--ok:#16794a;--okb:#e6f5ec;--bad:#c62828;--badb:#fdecec;--warn:#a85d00;--warnb:#fff3e0;--info:#2f5fb3;--infob:#e9f0fc;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#111018;--card:#1a1924;--ink:#eeedf5;--ink2:#acaac0;--ink3:#7f7d93;--line:#2b2a38;--acc:#a593ff;--acc2:#262140;--ok:#55c98a;--okb:#16291f;--bad:#ff7070;--badb:#341a1c;--warn:#f0a94b;--warnb:#33260f;--info:#86a9f0;--infob:#18223a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{background:var(--card);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}
.top{max-width:1240px;margin:0 auto;padding:12px 20px;display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.logo{display:flex;align-items:center;gap:8px;font-weight:800;font-size:17px;letter-spacing:-.01em}.logo small{font-weight:500;color:var(--ink3);font-size:12px}
.pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.p-ok{background:var(--okb);color:var(--ok)}.p-bad{background:var(--badb);color:var(--bad)}.p-warn{background:var(--warnb);color:var(--warn)}.p-info{background:var(--infob);color:var(--info)}.p-acc{background:var(--acc2);color:var(--acc)}.p-mute{background:var(--line);color:var(--ink2)}
nav.tabs{max-width:1240px;margin:0 auto;padding:0 20px;display:flex;gap:4px;overflow-x:auto}
nav.tabs button{border:0;background:none;color:var(--ink2);font:inherit;font-weight:600;padding:10px 12px;border-bottom:2px solid transparent;cursor:pointer;white-space:nowrap}
nav.tabs button[aria-selected=true]{color:var(--acc);border-color:var(--acc)}nav.tabs .n{margin-left:6px;font-size:11px;padding:1px 7px;border-radius:999px;background:var(--badb);color:var(--bad)}
main{max-width:1240px;margin:0 auto;padding:18px 20px 60px}
.story{font-size:19px;font-weight:650;line-height:1.35;margin:4px 0 14px;letter-spacing:-.01em}
.demo{background:var(--acc2);color:var(--ink);border-radius:12px;padding:10px 14px;margin-bottom:14px;font-size:13px}.demo b{color:var(--acc)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:11px 13px}.kpi small{color:var(--ink2);font-size:12px}.kpi b{display:block;font-size:24px;line-height:1.2;margin-top:2px;letter-spacing:-.02em}.kpi i{font-style:normal;color:var(--ink3);font-size:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin-bottom:14px}
h2{font-size:15px;margin:0 0 10px}h2 .sub{font-weight:500;color:var(--ink3);font-size:13px;margin-left:6px}
.tw{overflow-x:auto;-webkit-overflow-scrolling:touch}table{width:100%;border-collapse:collapse}.tw table{min-width:640px}th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink3);text-align:left;font-weight:600;padding:6px 8px;border-bottom:1px solid var(--line)}
td{padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}.muted{color:var(--ink2)}.small{font-size:12px}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px}
.feed{list-style:none;margin:0;padding:0}.feed li{display:grid;grid-template-columns:76px 128px 1fr auto;gap:12px;align-items:start;padding:10px 6px;border-bottom:1px solid var(--line)}
.feed li.new{animation:flash 2.4s ease-out}@keyframes flash{0%{background:var(--acc2)}100%{background:transparent}}
.feed .t{color:var(--ink3);font-size:12px;font-variant-numeric:tabular-nums;padding-top:2px}.feed .who b{display:block}.feed .who span{color:var(--ink3);font-size:12px}
.feed .what .tool{font-weight:650}.feed .what .why{color:var(--ink2);font-size:13px;margin-top:1px}.feed .r{text-align:right;white-space:nowrap}
.btn{border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-weight:600;font-size:12.5px;border-radius:8px;padding:5px 11px;cursor:pointer}
.btn:hover{border-color:var(--acc);color:var(--acc)}.btn.pri{background:var(--acc);border-color:var(--acc);color:#fff}.btn.pri:hover{opacity:.9;color:#fff}.btn.danger:hover{border-color:var(--bad);color:var(--bad)}
.inbox{border:1px solid var(--warn);background:var(--warnb)}.inbox h2{color:var(--warn)}
.bar{display:flex;height:7px;border-radius:5px;overflow:hidden;background:var(--line);width:110px;margin-top:5px}.bar span{display:block;height:100%}
.maps{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:12px}
.map h3{margin:0 0 3px;font-size:14px}.map .hl{font-size:13px;margin-bottom:9px}.parts{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.part{border:1.5px solid var(--line);border-radius:9px;padding:6px 8px;font-size:12px;color:var(--ink2);min-height:52px}.part b{display:block;color:var(--ink);font-size:12.5px}
.part.exposed{border-color:var(--bad);background:var(--badb)}.part.exposed b{color:var(--bad)}.part.ok{border-color:var(--ok)}.part.ok b{color:var(--ok)}.part.none{opacity:.65}
.find{border-left:3px solid var(--line);padding:6px 10px;margin:8px 0}.find.high{border-color:var(--bad)}.find.medium{border-color:var(--warn)}.find.low{border-color:var(--info)}.find .fix{font-size:13px;color:var(--ink2);margin-top:3px}
.gaps li{margin:4px 0}.empty{color:var(--ink3);padding:18px 4px;text-align:center}
.toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:9px 16px;border-radius:10px;font-size:13px;max-width:90vw;box-shadow:0 6px 24px rgba(0,0,0,.2);opacity:0;transition:opacity .2s;pointer-events:none}.toast.on{opacity:1}
footer{color:var(--ink3);font-size:12px;text-align:center;padding:10px 20px 30px}
@media (max-width:720px){.feed li{grid-template-columns:62px 1fr;}.feed .who{grid-column:2}.feed .what{grid-column:1/-1}.feed .r{grid-column:1/-1;text-align:left}.hide-s{display:none}}
</style></head><body>
<header><div class="top"><div class="logo"><svg width="22" height="22" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="13" fill="none" stroke="currentColor" stroke-width="3" style="color:var(--acc)"/><path d="M9 15.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" style="color:var(--acc)"/></svg>Saktum <small>control and proof for AI agents</small></div>
<span id="integrity"></span><span style="flex:1"></span><span class="muted small" id="updated"></span></div>
<nav class="tabs" role="tablist" id="tabs"></nav></header>
<main><div id="demo"></div><div class="story" id="story">Loading…</div><div class="kpis" id="kpis"></div><div id="view"></div></main>
<footer>Local only: this page is served from your machine and nothing leaves it. Every number comes from signed receipts on disk; check any log with <span class="mono">npx saktum receipts verify &lt;log&gt;</span>. <span id="ver"></span></footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>
"use strict";
let TOKEN="";try{const m=/token=([^&]+)/.exec(location.hash);if(m){TOKEN=decodeURIComponent(m[1]);try{sessionStorage.setItem("saktum-token",TOKEN)}catch(e){}history.replaceState(null,"",location.pathname)}else{try{TOKEN=sessionStorage.getItem("saktum-token")||""}catch(e){}}}catch(e){}
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const $=id=>document.getElementById(id);
let S=null,TAB="live",seen=new Set(),first=true,busy=false;
const TABS=[["live","Live"],["agents","Agents"],["exposure","Exposure"],["team","Team"]];
function fmtTok(t){return t>=1e6?(t/1e6).toFixed(1)+"M":t>=1e3?(t/1e3).toFixed(1)+"k":String(t)}
function fmtUsd(v){return v>=100?"$"+v.toFixed(0):v>=1?"$"+v.toFixed(2):"$"+v.toFixed(3)}
function cost(r){return r.tokens?fmtTok(r.tokens)+" tokens"+(r.costUsd!=null?" · "+fmtUsd(r.costUsd):""):"–"}
function ago(iso){if(!iso)return"never";const s=Math.max(0,(Date.now()-Date.parse(iso))/1000);return s<60?"just now":s<3600?Math.round(s/60)+" min ago":s<86400?Math.round(s/3600)+" h ago":Math.round(s/86400)+" d ago"}
function clock(iso){const d=new Date(iso);return d.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"})}
function toast(t){const e=$("toast");e.textContent=t;e.classList.add("on");clearTimeout(toast.h);toast.h=setTimeout(()=>e.classList.remove("on"),4200)}
async function api(path,body){const r=await fetch(path,{method:body?"POST":"GET",headers:{"x-saktum-token":TOKEN,"content-type":"application/json"},body:body?JSON.stringify(body):undefined});const j=await r.json().catch(()=>({error:"no answer"}));if(!r.ok)throw new Error(j.error||("HTTP "+r.status));return j}
const KIND={allowed:["p-ok","Allowed"],blocked:["p-bad","Blocked"],asked:["p-warn","Asked a person"],"would-block":["p-warn","Would block (observe)"],usage:["p-info","Usage"]};
const RISK={high:["p-bad","High risk"],medium:["p-warn","Medium"],low:["p-ok","Low"]};
const IDN={verified:["p-ok","Verified"],"self-registered":["p-warn","Self-registered"],local:["p-mute","Local"]};
function tabs(){const n=S?S.pending.length:0;$("tabs").innerHTML=TABS.map(([k,l])=>'<button role="tab" aria-selected="'+(TAB===k)+'" data-tab="'+k+'">'+l+(k==="agents"&&n?'<span class="n">'+n+'</span>':"")+"</button>").join("")}
function kpis(){const t=S.team.totals;const ex=S.exposure;const cards=[
 ["Agents",t.agents,t.highRiskAgents?t.highRiskAgents+" high risk":"none high risk"],
 ["Agent actions",t.actions,"recorded in signed receipts"],
 ["Blocked",t.blocked,"stopped by rules"],
 ["Sent to a person",t.asked,S.pending.length?S.pending.length+" waiting in your inbox":"none waiting"],
 ["Cost",t.tokens?fmtTok(t.tokens):"–",t.costUsd!=null?fmtUsd(t.costUsd)+" from your prices":t.tokens?"tokens (add prices for $)":"no usage yet"],
 ["Exposure",ex?ex.level.toUpperCase():"–",ex?ex.score+"/100 on "+esc(ex.machine):"not assessed"]];
 $("kpis").innerHTML=cards.map(c=>'<div class="kpi"><small>'+c[0]+"</small><b>"+esc(c[1])+"</b><i>"+esc(c[2])+"</i></div>").join("")}
function live(){const ev=S.live;if(!ev.length)return'<div class="card"><div class="empty">No agent actions yet. Use a coding agent in a repository with <span class="mono">.saktum/agents.yml</span>, and each decision appears here as it happens.</div></div>';
 let h='<div class="card"><h2>Live decisions<span class="sub">newest first · each one is a signed receipt</span></h2><ul class="feed">';
 for(const e of ev){const k=KIND[e.kind];const isNew=!first&&!seen.has(e.id);
  h+='<li class="'+(isNew?"new":"")+'"><div class="t">'+clock(e.at)+'</div><div class="who"><b>'+esc(e.agent)+"</b><span>"+esc(e.where)+(e.model?" · "+esc(e.model):"")+'</span></div><div class="what"><div class="tool">'+(e.kind==="usage"?"Session usage: "+fmtTok(e.tokens||0)+" tokens":esc(e.tool))+'</div><div class="why">'+esc(e.reason)+(e.rule?' <span class="mono">('+esc(e.rule)+")</span>":"")+'</div></div><div class="r"><span class="pill '+k[0]+'">'+k[1]+'</span><div class="small muted" style="margin-top:4px">'+(e.verified?"✓ receipt #"+e.seq:'<span style="color:var(--bad)">✗ log does not verify</span>')+"</div></div></li>"}
 for(const e of ev)seen.add(e.id);first=false;return h+"</ul></div>"}
function inbox(){if(!S.pending.length)return"";let h='<div class="card inbox"><h2>Waiting for your approval<span class="sub">'+S.pending.length+" request(s)</span></h2><div class=tw><table><tr><th>Agent</th><th>Action</th><th class=hide-s>Why it asks</th><th></th></tr>";
 for(const p of S.pending)h+="<tr><td><b>"+esc(p.agent)+'</b><div class="small muted">'+ago(p.at)+"</div></td><td>"+esc(p.action||p.tool)+(p.required>1?'<div class="small muted">'+p.approvals+" of "+p.required+" approvals</div>":"")+'</td><td class="hide-s small muted">'+esc(p.reason)+"</td><td style=text-align:right>"+(S.canApprove?'<button class="btn pri" data-approve="'+esc(p.id)+'" data-set="'+p.set+'">Approve</button>':'<span class="small muted">start with --key to approve</span>')+"</td></tr>";
 return h+"</table></div></div>"}
function agents(){const rows=S.team.agents;let h=inbox();if(!rows.length)return h+'<div class="card"><div class="empty">No agents yet.</div></div>';
 h+='<div class="card"><h2>Agents<span class="sub">'+rows.length+" · highest risk first</span></h2><div class=tw><table><tr><th>Agent</th><th>Identity</th><th class=hide-s>Permissions</th><th>Last seen</th><th>Actions</th><th>Cost</th><th>Risk</th><th></th></tr>";
 for(const a of rows){const r=RISK[a.risk],i=IDN[a.identity];const tot=Math.max(1,a.actions);
  const bar=a.actions?'<div class="bar" title="allowed, sent to a person, blocked"><span style="width:'+(a.allowed/tot*100)+'%;background:var(--ok)"></span><span style="width:'+(a.asked/tot*100)+'%;background:var(--warn)"></span><span style="width:'+(a.blocked/tot*100)+'%;background:var(--bad)"></span></div>':"";
  let act="";if(a.kind==="coding-agent")act=a.status==="blocked"?'<button class="btn" data-unblock="'+esc(a.id)+'">Unblock</button>':'<button class="btn danger" data-block="'+esc(a.id)+'">Block</button>';else if(a.kind==="mandated-agent"&&a.status==="active")act='<button class="btn danger" data-block="'+esc(a.id)+'">Revoke</button>';
  h+="<tr><td><b>"+esc(a.name)+"</b>"+(a.where.length?' <span class="muted">@ '+esc(a.where.join(", "))+"</span>":"")+'<div class="small muted">'+esc(a.kind.replace("-"," "))+(a.owner?" · owner "+esc(a.owner):"")+(a.models.length?" · "+esc(a.models.slice(0,3).join(", ")):"")+(a.modelChanges?' · <span style="color:var(--warn)">model changed '+a.modelChanges+"×</span>":"")+"</div>"+(a.status!=="active"?'<div><span class="pill p-bad" style="margin-top:4px">'+esc(a.status.toUpperCase())+'</span> <span class="small muted">'+esc(a.statusNote||"")+"</span></div>":"")+
   '</td><td><span class="pill '+i[0]+'" title="'+esc(a.identityNote)+'">'+i[1]+'</span></td><td class="hide-s small muted" style="max-width:260px">'+esc(a.permissions)+"</td><td class=small>"+ago(a.lastSeen)+"</td><td>"+(a.actions?a.actions+' <span class="small muted">('+a.blocked+" blocked, "+a.asked+" asked)</span>"+bar:'<span class="muted">–</span>')+"</td><td class=small>"+cost(a)+'</td><td><span class="pill '+r[0]+'">'+r[1]+'</span><div class="small muted" style="max-width:200px">'+esc(a.riskNote)+"</div></td><td style=text-align:right>"+act+"</td></tr>"}
 return h+"</table></div></div>"}
function exposure(){const x=S.exposure;if(!x)return'<div class="card"><div class="empty">No exposure assessed. Start without --no-machine, or pass --config &lt;file&gt;.</div></div>';
 let h='<div class="card"><h2>'+esc(x.machine)+': '+esc(x.level)+' exposure<span class="sub">'+x.score+"/100 · "+x.servers.length+" MCP server(s), "+x.governed+' governed · read from configuration only; nothing was started</span></h2><p class="muted" style="margin:0 0 12px">'+esc(x.story||"")+'</p><div class="maps">';
 for(const m of x.agents||[]){h+='<div class="map"><h3>'+esc(m.client)+'</h3><div class="hl"><span class="pill '+(m.exposed>=3?"p-bad":m.exposed?"p-warn":"p-ok")+'">'+m.exposed+" of "+m.total+' parts exposed</span></div><div class="parts">';
  for(const p of m.parts)h+='<div class="part '+p.status+'"><b>'+(p.status==="exposed"?"✗ ":p.status==="ok"?"✓ ":"– ")+esc(p.part)+"</b>"+esc(p.why)+"</div>";h+="</div></div>"}
 h+="</div></div>";if((x.findings||[]).length){h+='<div class="card"><h2>Findings<span class="sub">each with its fix</span></h2>';for(const f of x.findings)h+='<div class="find '+esc(f.severity)+'"><span class="pill '+(f.severity==="high"?"p-bad":f.severity==="medium"?"p-warn":"p-info")+'">'+esc(f.severity)+"</span> <b>"+esc(f.title)+'</b><div class="fix"><b>Fix:</b> '+esc(f.fix)+"</div></div>";h+="</div>"}
 return h}
function team(){const t=S.team;let h='<div class="card"><h2>Repositories<span class="sub">'+t.totals.reposEnforced+" of "+t.totals.repos+' enforce rules on coding agents</span></h2><div class=tw><table><tr><th>Repository</th><th>Rules</th><th>Hooks</th><th>Actions</th><th>Cost</th><th>Integrity</th><th class=hide-s>Last activity</th></tr>';
 for(const r of t.repos){const hooks=[r.claudeCode?"Claude Code":"",r.cursor?"Cursor":"",r.gitHooks?"git":""].filter(Boolean);
  h+="<tr><td><b>"+esc(r.name)+"</b>"+(r.models.length?'<div class="small muted">'+esc(r.models.slice(0,3).join(", "))+"</div>":"")+'</td><td><span class="pill '+(r.rules==="ok"?(r.mode==="enforce"?"p-ok":"p-warn"):"p-bad")+'">'+esc(r.rules==="ok"?r.mode:r.rules)+"</span>"+(r.orgCompliant===false?'<div class="small" style="color:var(--warn)">looser than the organisation</div>':r.orgCompliant?'<div class="small muted">meets organisation rules</div>':"")+"</td><td class=small>"+(hooks.length?esc(hooks.join(", ")):'<span style="color:var(--bad)">none</span>')+"</td><td>"+(r.actions?r.actions+' <span class="small muted">('+r.blocked+" blocked, "+r.asked+" asked)</span>":'<span class="muted">–</span>')+"</td><td class=small>"+cost(r)+"</td><td class=small>"+(r.tampered?'<span style="color:var(--bad)">✗ '+r.tampered+" do not verify</span>":r.logs?'<span style="color:var(--ok)">✓ '+r.logs+" log(s) verify</span>":"–")+'</td><td class="hide-s small muted">'+ago(r.lastActivity)+"</td></tr>"}
 h+="</table></div></div>";if(t.machines.length){h+='<div class="card"><h2>Machines</h2><div class=tw><table><tr><th>Machine</th><th>Exposure</th><th>Servers</th><th class=hide-s>Headline</th></tr>';for(const m of t.machines)h+="<tr><td><b>"+esc(m.machine)+'</b></td><td><span class="pill '+(m.level==="high"?"p-bad":m.level==="medium"?"p-warn":"p-ok")+'">'+esc(m.level)+"</span></td><td>"+m.servers+' <span class="small muted">('+m.governed+' governed)</span></td><td class="hide-s small muted">'+esc(m.headline)+"</td></tr>";h+="</table></div></div>"}
 h+='<div class="card"><h2>To close<span class="sub">'+t.gaps.length+"</span></h2>"+(t.gaps.length?'<ul class="gaps">'+t.gaps.map(g=>"<li>"+esc(g)+"</li>").join("")+"</ul>":'<div class="empty">Nothing to close.</div>')+"</div>";return h}
function render(){if(!S)return;tabs();$("story").textContent=S.team.story;kpis();
 $("demo").innerHTML=S.demo?'<div class="demo"><b>'+esc(S.demo.title)+"</b> · "+esc(S.demo.note)+"</div>":"";
 const it=S.integrity;$("integrity").innerHTML=it.logs?(it.tampered?'<span class="pill p-bad">✗ '+it.tampered+" of "+it.logs+" receipt logs do not verify</span>":'<span class="pill p-ok">✓ all '+it.logs+" receipt logs verify</span>"):'<span class="pill p-mute">no receipts yet</span>';
 $("updated").textContent="updated "+clock(S.generatedAt);$("ver").textContent="Saktum "+S.version+".";
 $("view").innerHTML=TAB==="live"?live():TAB==="agents"?agents():TAB==="exposure"?exposure():team()}
async function poll(){if(busy)return;busy=true;try{S=await api("/api/state");render()}catch(e){$("story").textContent=/token/.test(e.message)?"Open the link that saktum ui printed (it includes the access token).":"Cannot reach saktum ui: "+e.message}finally{busy=false}}
document.addEventListener("click",async ev=>{const b=ev.target.closest("button");if(!b)return;
 if(b.dataset.tab){TAB=b.dataset.tab;if(TAB==="live")first=false;render();return}
 try{if(b.dataset.approve){b.disabled=true;const r=await api("/api/approve",{id:b.dataset.approve,set:Number(b.dataset.set)});toast(r.message)}
  else if(b.dataset.block){const reason=prompt("Why? (recorded in the signed block)","");if(reason===null)return;b.disabled=true;const r=await api("/api/block",{agent:b.dataset.block,reason});toast(r.message)}
  else if(b.dataset.unblock){b.disabled=true;const r=await api("/api/unblock",{agent:b.dataset.unblock});toast(r.message)}
  await poll()}catch(e){toast(e.message);b.disabled=false}});
poll();setInterval(poll,1500);
</script></body></html>`;
