// v0.18: local web console. One page for receipts (with verification outcome), KPIs, trust score, pending approvals
// (approve in one click, signed by the owner's key held by this local process) and recent refusals.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { approveAction, kpis, listPending, parseReceiptLog, trustScore, verifyReceiptsWithTrust, type Mandate, type Trust } from "@saktum/testkit-core";
import type { SigningKey } from "@saktum/sign";

export function startConsole(o: { receipts: string[]; approvals?: string; mandate?: Mandate; key?: SigningKey; trust?: Trust; port: number }) {
  const state = () => ({
    logs: o.receipts.filter(existsSync).map((f) => { const e = parseReceiptLog(readFileSync(f, "utf8"));
      return { file: f, outcome: verifyReceiptsWithTrust(e, o.trust).outcome, kpi: kpis(e), score: trustScore(e),
        refusals: e.filter((x) => x.receipt.outcome === "deny").slice(-10).reverse().map((x) => ({ at: x.receipt.issuedAt, tool: x.receipt.envelope.tool, code: x.result.code, reason: x.receipt.reason })),
        recent: e.slice(-15).reverse().map((x) => ({ at: x.receipt.issuedAt, tool: x.receipt.envelope.tool, protocol: x.receipt.envelope.protocol, outcome: x.receipt.outcome, code: x.result.code })) }; }),
    pending: o.approvals ? listPending(o.approvals) : [], canApprove: Boolean(o.mandate && o.key) });
  const srv = createServer(async (req, res) => {
    if (req.url === "/api/state") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(state())); return; }
    if (req.url === "/api/approve" && req.method === "POST" && o.mandate && o.key) {
      let b = ""; for await (const c of req) { b += c; if (b.length > 10_000) return void res.writeHead(413).end(); }
      try { const id = String((JSON.parse(b) as { id?: string }).id ?? ""); approveAction(o.mandate, id, o.key, 60, o.approvals); res.writeHead(200).end("{}"); } catch (e) { res.writeHead(400).end(JSON.stringify({ error: String((e as Error).message) })); }
      return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'" }).end(PAGE);
  });
  return new Promise<typeof srv>((ok) => srv.listen(o.port, "127.0.0.1", () => ok(srv)));
}
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Saktum console</title>
<style>:root{--bg:#fbfbfd;--card:#fff;--ink:#16161d;--ink2:#55556a;--line:#e3e2ec;--accent:#5a3fc0;--ok:#1d7a46;--bad:#c62828;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#121218;--card:#1b1b24;--ink:#ececf3;--ink2:#a5a5b8;--line:#2c2c3a;--accent:#9d86ff;--ok:#55c98a;--bad:#ff6b6b}}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}main{max-width:1100px;margin:0 auto;padding:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin:10px 0}
b.big{font-size:22px;display:block}table{width:100%;border-collapse:collapse}td,th{padding:5px 6px;border-top:1px solid var(--line);text-align:left;font-size:13px}
.ok{color:var(--ok)}.bad{color:var(--bad)}button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:5px 12px;cursor:pointer}h2{font-size:16px;margin:18px 0 6px}</style>
<main><h1>Saktum console</h1><p style="color:var(--ink2)">Local view of your receipts and approvals. Nothing leaves this machine.</p><div id="app">Loading…</div></main>
<script>
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
async function load(){const s=await (await fetch("/api/state")).json();let h="";
 h+="<h2>Pending approvals</h2>"+(s.pending.length?'<div class="card"><table><tr><th>Agent</th><th>Tool</th><th>Why</th><th></th></tr>'+s.pending.map(p=>"<tr><td>"+esc(p.agent)+"</td><td>"+esc(p.tool)+"</td><td>"+esc(p.reason)+"</td><td>"+(s.canApprove?'<button data-id="'+esc(p.id)+'">Approve</button>':"")+"</td></tr>").join("")+"</table></div>":'<p style="color:var(--ink2)">None.</p>');
 for(const l of s.logs){h+="<h2>"+esc(l.file)+"</h2><div class=grid>"+[["Outcome",l.outcome,l.outcome==="VERIFIED"?"ok":l.outcome==="TAMPERED"?"bad":""],["Calls",l.kpi.calls],["Allowed",l.kpi.allowed],["Blocked",l.kpi.blocked],["Self-corrected",l.kpi.selfCorrected],["Trust score",l.score.score+" "+l.score.band]].map(([k,v,c])=>'<div class=card><span style="color:var(--ink2)">'+k+'</span><b class="big '+(c||"")+'">'+esc(v)+"</b></div>").join("")+"</div>";
  h+='<div class=card><b>Recent</b><table><tr><th>When</th><th>Tool</th><th>Protocol</th><th>Outcome</th><th>Code</th></tr>'+l.recent.map(r=>"<tr><td>"+esc(r.at.slice(11,19))+"</td><td>"+esc(r.tool)+"</td><td>"+esc(r.protocol)+'</td><td class="'+(r.outcome==="allow"?"ok":"bad")+'">'+esc(r.outcome)+"</td><td>"+esc(r.code)+"</td></tr>").join("")+"</table></div>";
  if(l.refusals.length)h+='<div class=card><b>Refusals</b><table>'+l.refusals.map(r=>"<tr><td>"+esc(r.tool)+"</td><td>"+esc(r.code)+"</td><td>"+esc(r.reason)+"</td></tr>").join("")+"</table></div>";}
 document.getElementById("app").innerHTML=h;
 document.querySelectorAll("button[data-id]").forEach(b=>b.onclick=async()=>{b.disabled=true;await fetch("/api/approve",{method:"POST",body:JSON.stringify({id:b.dataset.id})});load();});}
load();setInterval(load,5000);
</script>`;
