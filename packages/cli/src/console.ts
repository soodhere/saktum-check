// v0.18: local web console. One page for receipts (with verification outcome), KPIs, trust score, pending approvals
// (approve in one click, signed by the owner's key held by this local process) and recent refusals.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { approvalsRequired, approveAction, kpis, listPending, parseReceiptLog, trustScore, verifyReceiptsWithTrust, type Mandate, type Trust } from "@saktum/testkit-core";
import type { SigningKey } from "@saktum/sign";

export function startConsole(o: { receipts: string[]; approvals?: string | string[]; mandate?: Mandate | Mandate[]; key?: SigningKey; trust?: Trust; port: number; token?: string }) {
  // v0.19: one approval inbox across several agents (approval files paired with mandates by position), and an access token.
  const sets = (Array.isArray(o.approvals) ? o.approvals : o.approvals ? [o.approvals] : []).map((file, i) => ({ file, mandate: Array.isArray(o.mandate) ? o.mandate[i] : o.mandate }));
  const state = () => ({
    logs: o.receipts.filter(existsSync).map((f) => { const e = parseReceiptLog(readFileSync(f, "utf8"));
      return { file: f, outcome: verifyReceiptsWithTrust(e, o.trust).outcome, kpi: kpis(e), score: trustScore(e),
        refusals: e.filter((x) => x.receipt.outcome === "deny").slice(-10).reverse().map((x) => ({ at: x.receipt.issuedAt, tool: x.receipt.envelope.tool, code: x.result.code, reason: x.receipt.reason })),
        recent: e.slice(-15).reverse().map((x) => ({ at: x.receipt.issuedAt, tool: x.receipt.envelope.tool, protocol: x.receipt.envelope.protocol, outcome: x.receipt.outcome, code: x.result.code })) }; }),
    pending: sets.flatMap((st, set) => listPending(st.file, st.mandate ? approvalsRequired(st.mandate) : 1).map((p) => ({ ...p, set, agentName: st.mandate?.agent.name }))), canApprove: Boolean(o.key && sets.some((st) => st.mandate)) });
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://localhost");
    if (o.token && u.pathname.startsWith("/api/") && u.searchParams.get("token") !== o.token && req.headers["x-saktum-token"] !== o.token) { res.writeHead(401).end("{}"); return; }
    req.url = u.pathname;
    if (req.url === "/api/state") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(state())); return; }
    if (req.url === "/api/approve" && req.method === "POST" && o.key) {
      let b = ""; for await (const c of req) { b += c; if (b.length > 10_000) return void res.writeHead(413).end(); }
      try { const q = JSON.parse(b) as { id?: string; set?: number }; const st = sets[Number(q.set ?? 0)];
        if (!st?.mandate) throw new Error("no mandate for this approval"); approveAction(st.mandate, String(q.id ?? ""), o.key, 60, st.file); res.writeHead(200).end("{}"); } catch (e) { res.writeHead(400).end(JSON.stringify({ error: String((e as Error).message) })); }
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
const why=r=>{var x=String(r||"").split(" [approval request")[0].replace("propose mandate: ","");return x.indexOf("ask your user to approve")===0?"It changes data, so it needs your approval":x.charAt(0).toUpperCase()+x.slice(1)};
const story=(l,wait)=>{const k=l.kpi;const parts=[k.allowed+" allowed",k.blocked+" blocked"];if(k.selfCorrected)parts.push(k.selfCorrected+" self-corrected");return k.calls+" agent action"+(k.calls===1?"":"s")+": "+parts.join(", ")+(wait?", "+wait+" waiting for you":"")+(l.outcome==="VERIFIED"?". Every receipt verifies.":l.outcome==="TAMPERED"?". The record does not verify: look at it now.":".")};
const TOK=new URLSearchParams(location.search).get("token")||"";const api=p=>p+(TOK?"?token="+encodeURIComponent(TOK):"");
async function load(){const s=await (await fetch(api("/api/state"))).json();let h="";
 h+="<h2>Pending approvals</h2>"+(s.pending.length?'<div class="card"><table><tr><th>Agent</th><th>Exactly what it wants to do</th><th>Why it needs you</th><th></th></tr>'+s.pending.map(p=>"<tr><td>"+esc(p.agentName||p.agent)+"</td><td><code>"+esc(p.action||p.tool)+"</code></td><td>"+esc(why(p.reason))+"</td><td>"+(p.approvals?'<small style="color:var(--ink2)">approved by '+esc(p.approvedBy.join(", "))+'</small> ':"")+(s.canApprove?'<button data-id="'+esc(p.id)+'" data-set="'+p.set+'">Approve</button>':"")+"</td></tr>").join("")+"</table></div>":'<p style="color:var(--ink2)">None.</p>');
 for(const l of s.logs){const wait=s.pending.length;h+="<h2>"+esc(l.file)+"</h2><p><b>"+esc(story(l,wait))+"</b></p><div class=grid>"+[["Outcome",l.outcome,l.outcome==="VERIFIED"?"ok":l.outcome==="TAMPERED"?"bad":""],["Calls",l.kpi.calls],["Allowed",l.kpi.allowed],["Blocked",l.kpi.blocked],["Self-corrected",l.kpi.selfCorrected],["Trust score",l.score.score+" "+l.score.band]].map(([k,v,c])=>'<div class=card><span style="color:var(--ink2)">'+k+'</span><b class="big '+(c||"")+'">'+esc(v)+"</b></div>").join("")+"</div>";
  h+='<div class=card><b>Recent</b><table><tr><th>When</th><th>Tool</th><th>Protocol</th><th>Outcome</th><th>Code</th></tr>'+l.recent.map(r=>"<tr><td>"+esc(r.at.slice(11,19))+"</td><td>"+esc(r.tool)+"</td><td>"+esc(r.protocol)+'</td><td class="'+(r.outcome==="allow"?"ok":"bad")+'">'+esc(r.outcome)+"</td><td>"+esc(r.code)+"</td></tr>").join("")+"</table></div>";
  if(l.refusals.length)h+='<div class=card><b>Refusals</b><table>'+l.refusals.map(r=>"<tr><td>"+esc(r.tool)+"</td><td>"+esc(r.code)+"</td><td>"+esc(r.reason)+"</td></tr>").join("")+"</table></div>";}
 document.getElementById("app").innerHTML=h;
 document.querySelectorAll("button[data-id]").forEach(b=>b.onclick=async()=>{b.disabled=true;await fetch(api("/api/approve"),{method:"POST",body:JSON.stringify({id:b.dataset.id,set:Number(b.dataset.set)})});load();});}
load();setInterval(load,5000);
</script>`;
