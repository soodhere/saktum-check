# Generates /learn pages for the Saktum website from lessons.py.
import html, json, os, re, shutil, zipfile
here = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(here, "lessons.py")).read())
site = "/mnt/user-data/outputs/saktum-site"; out = os.path.join(site, "learn"); os.makedirs(out, exist_ok=True)
ent = open(os.path.join(site, "enterprise.html")).read()
head0 = ent[:ent.index("<main>")]; foot = ent[ent.index('<footer class="sk-foot"'):]
def head(title, desc):
    h = re.sub(r"<title>.*?</title>", f"<title>{html.escape(title)}</title>", head0, count=1)
    return re.sub(r'<meta name="description"[^>]*>', f'<meta name="description" content="{html.escape(desc)}">', h, count=1)
e = lambda s: html.escape(str(s), quote=False)
def disp(c): return re.sub(r"\{(\w+)\}", lambda m: DISPLAY.get(m.group(1), m.group(1)), c)
CSS = """<style>
.lw{max-width:860px;margin:0 auto;padding:30px 20px 60px}.lw h1{font-size:clamp(30px,4.4vw,42px);line-height:1.12;margin:4px 0 10px}.lw h2{font-size:22px;margin:30px 0 8px}
.lead{font-size:18px;color:var(--ink-2,#55556a);margin:0 0 14px}.crumb{font-size:13.5px;color:var(--ink-2,#55556a)}.crumb a{color:inherit}
.box{border:1px solid var(--line,#e3e2ec);border-radius:14px;padding:16px 18px;margin:16px 0;background:var(--card,#fff)}
.why{border-left:3px solid var(--accent,#5a3fc0);background:var(--soft,#f2f1f7);padding:12px 16px;border-radius:0 12px 12px 0;margin:16px 0}
.step{display:grid;grid-template-columns:32px minmax(0,1fr);gap:12px;margin:18px 0}.num{width:28px;height:28px;border-radius:50%;background:var(--accent,#5a3fc0);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px}
.step p{margin:2px 0 8px}.cb{position:relative;margin:6px 0}.cb pre{margin:0;padding:11px 64px 11px 13px;border:1px solid var(--line,#e3e2ec);border-radius:10px;background:var(--soft,#f2f1f7);overflow-x:auto;white-space:pre-wrap;word-break:break-word;font:13px/1.55 ui-monospace,Menlo,Consolas,monospace}
.copy{position:absolute;top:7px;right:7px;font-size:12px;padding:4px 9px;border-radius:7px;border:1px solid var(--line,#e3e2ec);background:var(--card,#fff);color:var(--ink,#16161d);cursor:pointer}
.see{font-size:14.5px;color:var(--ink-2,#55556a);margin:6px 0 0}.see b{color:var(--ok,#1d7a46)}
.quiz button{display:block;width:100%;text-align:left;margin:6px 0;padding:10px 12px;border-radius:10px;border:1px solid var(--line,#e3e2ec);background:var(--card,#fff);color:var(--ink,#16161d);cursor:pointer;font:inherit}
.quiz button.right{border-color:var(--ok,#1d7a46);background:rgba(29,122,70,.08)}.quiz button.wrong{border-color:#c62828;background:rgba(198,40,40,.06)}.quiz .ex{display:none;margin-top:8px;color:var(--ink-2,#55556a)}
.nav{display:flex;justify-content:space-between;gap:10px;margin-top:30px;flex-wrap:wrap}.nav a{border:1px solid var(--line,#e3e2ec);border-radius:12px;padding:10px 14px;text-decoration:none;color:inherit;background:var(--card,#fff);max-width:48%}.nav a:hover{border-color:var(--accent,#5a3fc0)}
.done{display:inline-flex;align-items:center;gap:8px;margin-top:18px;padding:10px 16px;border-radius:10px;border:1px solid var(--accent,#5a3fc0);background:var(--card,#fff);color:var(--accent,#5a3fc0);font-weight:600;cursor:pointer;font-size:15px}.done.on{background:var(--accent,#5a3fc0);color:#fff}
.wk{margin:26px 0 8px}.wk h2{margin:0}.wk p{margin:2px 0 0;color:var(--ink-2,#55556a)}
.ls{display:grid;gap:10px;margin-top:10px}.ls a{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:12px;align-items:center;border:1px solid var(--line,#e3e2ec);border-radius:12px;padding:12px 14px;text-decoration:none;color:inherit;background:var(--card,#fff)}.ls a:hover{border-color:var(--accent,#5a3fc0)}
.ls .n{width:30px;height:30px;border-radius:50%;border:2px solid var(--accent,#5a3fc0);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;color:var(--accent,#5a3fc0)}.ls a.ok .n{background:var(--accent,#5a3fc0);color:#fff}
.ls small{color:var(--ink-2,#55556a)}.bar{height:8px;border-radius:99px;background:var(--soft,#f2f1f7);overflow:hidden;margin:10px 0 4px}.bar i{display:block;height:100%;width:0;background:var(--accent,#5a3fc0);transition:width .3s}
.box code{white-space:nowrap}.kit{display:inline-block;margin-top:6px;padding:10px 16px;border-radius:10px;background:var(--accent,#5a3fc0);color:#fff;text-decoration:none;font-weight:600}
@media (max-width:600px){.nav a{max-width:100%}.ls a{grid-template-columns:30px minmax(0,1fr)}.ls a small.t{display:none}}
</style>"""
JS = """<script>(function(){var K="saktum-academy-done";function get(){try{return JSON.parse(localStorage.getItem(K)||"[]")}catch(e){return[]}}function put(v){try{localStorage.setItem(K,JSON.stringify(v))}catch(e){}}
document.querySelectorAll(".copy").forEach(function(b){b.addEventListener("click",function(){var t=b.previousElementSibling.innerText;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){b.textContent="Copied";setTimeout(function(){b.textContent="Copy"},1400)}).catch(function(){b.textContent="Select and copy"})})});
document.querySelectorAll(".quiz").forEach(function(q){var a=Number(q.getAttribute("data-a"));q.querySelectorAll("button").forEach(function(b,i){b.addEventListener("click",function(){q.querySelectorAll("button").forEach(function(x,j){x.classList.remove("right","wrong");if(j===a)x.classList.add("right")});if(i!==a)b.classList.add("wrong");q.querySelector(".ex").style.display="block"})})});
var d=document.querySelector(".done");if(d){var s=d.getAttribute("data-slug");function draw(){var on=get().indexOf(s)>=0;d.classList.toggle("on",on);d.textContent=on?"\\u2713 Completed":"Mark this lesson complete"}draw();d.addEventListener("click",function(){var v=get(),i=v.indexOf(s);if(i>=0)v.splice(i,1);else v.push(s);put(v);draw()})}
var ls=document.querySelectorAll(".ls a[data-slug]");if(ls.length){var v=get(),n=0;ls.forEach(function(a){if(v.indexOf(a.getAttribute("data-slug"))>=0){a.classList.add("ok");n++}});var b=document.querySelector(".bar i"),t=document.querySelector(".prog");if(b)b.style.width=(100*n/ls.length)+"%";if(t)t.textContent=n+" of "+ls.length+" lessons completed"}})();</script>"""
total = sum(x["mins"] for x in L)
for i, les in enumerate(L):
    n = i + 1; wk = WEEKS[les["week"] - 1]; steps = []; k = 0
    for s in les["steps"]:
        k += 1; body = f'<p>{e(s["t"])}</p>' if s.get("t") else ""
        if s.get("c"): body += f'<div class="cb"><pre><code>{e(disp(s["c"]))}</code></pre><button class="copy" type="button">Copy</button></div>'
        if s.get("see"): body += f'<p class="see"><b>You should see:</b> {e(s["see"]).replace("\u23f8", "\u23f8\ufe0f").replace("\u26d4", "\u26d4\ufe0f")}</p>'
        steps.append(f'<div class="step"><div class="num">{k}</div><div>{body}</div></div>')
    q, opts, ans, ex = les["quiz"]
    quiz = f'<div class="box quiz" data-a="{ans}"><b>Check yourself:</b> {e(q)}' + "".join(f"<button type=\"button\">{e(o)}</button>" for o in opts) + f'<p class="ex">{e(ex)}</p></div>'
    prev = f'<a href="/learn/{L[i-1]["slug"]}"><small>&larr; Lesson {n-1}</small><br>{e(L[i-1]["title"])}</a>' if i else '<a href="/learn"><small>&larr; Academy</small><br>All lessons</a>'
    nxt = f'<a href="/learn/{L[i+1]["slug"]}" style="text-align:right"><small>Lesson {n+1} &rarr;</small><br>{e(L[i+1]["title"])}</a>' if i + 1 < len(L) else '<a href="/learn" style="text-align:right"><small>Finished &rarr;</small><br>Back to the Academy</a>'
    kitbtn = '<p><a class="kit" href="/learn/saktum-academy-kit.zip">Download the practice kit</a></p>' if les["slug"] == "install" else ""
    page = head(f"{les['title']} · Saktum Academy", les["goal"]) + "<main>" + CSS + f"""<div class="lw">
<div class="crumb"><a href="/learn">Saktum Academy</a> &middot; {wk[0]}: {e(wk[1])} &middot; Lesson {n} of {len(L)} &middot; about {les['mins']} minutes</div>
<h1>{e(les['title'])}</h1><p class="lead">{e(les['goal'])}</p>
<div class="why"><b>Why it matters.</b> {e(les['why'])}</div>{kitbtn}
<h2>Steps</h2>{''.join(steps)}
{quiz}
<button class="done" type="button" data-slug="{les['slug']}">Mark this lesson complete</button>
<p class="see" style="margin-top:14px">Commands run from the practice kit folder, in PowerShell, Terminal or any shell. Stuck? <a href="/troubleshooting">Troubleshooting</a> &middot; <a href="/guide">Developer guide</a> &middot; to start over, run <code>.\\reset.ps1</code> (Windows) or <code>./reset.sh</code>.</p>
<div class="nav">{prev}{nxt}</div></div>""" + JS + "</main>\n" + foot
    open(os.path.join(out, les["slug"] + ".html"), "w").write(page)
weeks = ""
for w, (wn, wt, wd) in enumerate(WEEKS, 1):
    items = "".join(f'<a href="/learn/{x["slug"]}" data-slug="{x["slug"]}"><span class="n">{L.index(x)+1}</span><span><b>{e(x["title"])}</b><br><small>{e(x["goal"])}</small></span><small class="t">{x["mins"]} min</small></a>' for x in L if x["week"] == w)
    weeks += f'<div class="wk"><h2>{wn}: {e(wt)}</h2><p>{e(wd)}</p></div><div class="ls">{items}</div>'
hub = head("Saktum Academy", "A free five-week course in governing AI agents with Saktum: discover, govern, approve, prove and run at scale, with a practice kit and every command explained.") + "<main>" + CSS + f"""<div class="lw">
<div class="crumb">Saktum Academy</div><h1>Learn to govern AI agents, in five weeks</h1>
<p class="lead">A free, hands-on course: {len(L)} short lessons, about {round(total/60)} hours in all. You'll check tools, govern an agent, approve risky actions, produce evidence anyone can verify, and run it all centrally. Everything runs on your own computer with a pretend customer database.</p>
<div class="box"><b>Before you start:</b> Node.js 20 or later, and about 15 minutes a lesson. Install Saktum with <code>npm install -g saktum@{V}</code>, then download the practice kit.<br><a class="kit" href="/learn/saktum-academy-kit.zip" style="margin-top:10px">Download the practice kit</a>
<div class="bar"><i></i></div><small class="prog see">0 of {len(L)} lessons completed</small></div>
<p class="see">A suggested pace: four lessons a week, or the whole course over a few evenings. Your progress is saved in this browser only.</p>
{weeks}
<div class="box" style="margin-top:28px"><b>For teams.</b> Running a pilot at work? The <a href="/enterprise">four-week design-partner pilot</a> follows the same path on one of your real MCP servers.</div></div>""" + JS + "</main>\n" + foot
open(os.path.join(out, "index.html"), "w").write(hub)
# kit zip
zp = os.path.join(out, "saktum-academy-kit.zip")
with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
    kit = os.path.join(here, "kit")
    for root_, dirs, files in os.walk(kit):  # v0.27: include folders (codex-history, agent-files-repo), not just top-level files
        dirs.sort()
        for f in sorted(files):
            full = os.path.join(root_, f); z.write(full, "saktum-academy-kit/" + os.path.relpath(full, kit).replace(os.sep, "/"))
print("pages:", len(L) + 1, "| kit files:", len(os.listdir(os.path.join(here, "kit"))), "| total minutes:", total)
