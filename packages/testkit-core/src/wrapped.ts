// Wrapped (v0.25): a year in review of what your coding agents did, made to be shared. Built on replay, from local
// history only. Counts only by design: no project names, no paths, no file names, and commands only when they are
// well-known tools (git, npm, pytest...), so the card and the share text are safe to post.
import { actionLabel, replayActions, AGENT_NAME, type ReplayAction, type ReplayAgent, type ReplayUsage } from "./replay.js";
import type { RepoRules } from "./rules.js";

export interface WrappedReport {
  saktumWrapped: "0.1"; title: string; from: string; to: string;
  agents: { agent: ReplayAgent; name: string; actions: number }[];
  actions: number; sessions: number; projects: number; activeDays: number; longestStreak: number;
  busiestDay?: { date: string; actions: number }; busiestHour?: number; nightShare: number;
  kinds: { shell: number; edits: number; reads: number; search: number; web: number; mcp: number; other: number };
  topCommands: { command: string; count: number }[];
  moments: { label: string; count: number }[];
  wouldBlock: number; wouldAsk: number; rules: string;
  models: { model: string; tokens: number }[]; tokens: number;
  persona: { name: string; why: string };
  /** First and last day with history, and whether history starts well after the period does (Claude Code keeps 30 days by default). */
  firstDay?: string; lastDay?: string; partial?: boolean;
  /** Set on a team card made with mergeWrapped. */
  team?: { people: number; personas: { name: string; count: number }[] };
}

// Well-known commands only: anything else is counted as "other", so private script and tool names never appear.
const KNOWN = new Set(("git npm npx pnpm yarn bun node deno tsc python python3 pip pip3 uv uvx poetry pytest ruff black mypy cargo rustc go make cmake " +
  "docker kubectl helm terraform ls cat head tail grep rg find sed awk echo mkdir cp mv rm touch chmod curl wget jq gh ssh " +
  "java mvn gradle dotnet ruby gem bundle rails php composer swift xcodebuild flutter dart vitest jest eslint prettier tsx " +
  "psql mysql sqlite3 redis-cli aws gcloud az vercel wc sort diff patch tar unzip zip open code ps kill which env export source cd pwd").split(" "));
const SUB = new Set(("status diff log add commit push pull fetch checkout switch branch merge rebase stash reset restore clone init tag show " +
  "test install run build ci exec add remove update publish lint start dev up down apply plan get describe logs").split(" "));
function commandName(cmd: string): string | undefined {
  const words = cmd.trim().replace(/^(sudo|time|env\s+\S+=\S+)\s+/, "").split(/\s+/);
  const w0 = (words[0] ?? "").toLowerCase(); if (!KNOWN.has(w0)) return undefined;
  const w1 = (words[1] ?? "").toLowerCase();
  return ["git", "npm", "pnpm", "yarn", "bun", "cargo", "go", "docker", "kubectl", "terraform", "gh", "uv", "poetry"].includes(w0) && SUB.has(w1) ? `${w0} ${w1}` : w0;
}
const TEST = /^(npm|pnpm|yarn|bun) (run )?test\b|^(pytest|vitest|jest)\b|^(go|cargo) test\b|^python3? -m (pytest|unittest)\b|^make test\b/;
const MOMENTS: [RegExp, string][] = [
  [/^git push --force$/, "force pushes tried"], [/^rm -rf$/, "rm -rf runs"], [/\.env files$/, ".env file reads and edits"],
  [/^download piped into a shell$/, "downloads piped into a shell"], [/^dropping tables$/, "tables dropped or truncated"],
  [/credential files$/, "credential files touched"], [/^(Edit|MultiEdit|Write) CI workflows$/, "CI workflow edits"]];

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Build the year in review. tzOffsetMinutes is Date#getTimezoneOffset() on the person's machine, for local hours. */
export function buildWrapped(actions: ReplayAction[], usage: ReplayUsage[], rules: RepoRules, o: { from: string; to: string; title: string; rulesName: string; tzOffsetMinutes?: number }): WrappedReport {
  const rep = replayActions(actions, rules, { from: o.from, to: o.to, rulesName: o.rulesName, usage });
  const off = (o.tzOffsetMinutes ?? 0) * 60_000;
  const perDay = new Map<string, number>(); const hours = new Array<number>(24).fill(0);
  const kinds = { shell: 0, edits: 0, reads: 0, search: 0, web: 0, mcp: 0, other: 0 };
  const cmds = new Map<string, number>(); const moments = new Map<string, number>(); let tests = 0, gitPush = 0;
  for (const a of actions) {
    const local = Date.parse(a.at) - off; const d = day(local); perDay.set(d, (perDay.get(d) ?? 0) + 1); hours[new Date(local).getUTCHours()]!++;
    const t = a.tool;
    if (typeof a.input.command === "string") {
      kinds.shell++; const c = a.input.command.trim(); const name = commandName(c); if (name) cmds.set(name, (cmds.get(name) ?? 0) + 1);
      if (TEST.test(c)) tests++; if (/^git\s+push\b/.test(c)) gitPush++;
    } else if (/^(Edit|MultiEdit|Write|NotebookEdit|apply_patch)$/.test(t)) kinds.edits++;
    else if (/^(Read|NotebookRead|View)$/.test(t)) kinds.reads++;
    else if (/^(Grep|Glob|LS|Search)$/.test(t)) kinds.search++;
    else if (/^(WebFetch|WebSearch)$/.test(t)) kinds.web++;
    else if (t.startsWith("mcp__")) kinds.mcp++;
    else kinds.other++;
    const label = actionLabel(a);
    for (const [re, name] of MOMENTS) if (re.test(label)) moments.set(name, (moments.get(name) ?? 0) + 1);
  }
  const days = [...perDay.keys()].sort(); let streak = 0, best = 0, prev = "";
  for (const d of days) { streak = prev && Date.parse(d) - Date.parse(prev) === 86_400_000 ? streak + 1 : 1; best = Math.max(best, streak); prev = d; }
  const busiest = [...perDay].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const peak = hours.indexOf(Math.max(...hours));
  const night = actions.length ? hours.reduce((s, n, h) => s + (h >= 22 || h < 6 ? n : 0), 0) / actions.length : 0;
  const tokens = rep.models.reduce((s, m) => s + m.tokens, 0);
  const n = Math.max(1, actions.length); const shell = Math.max(1, kinds.shell);
  const risky = (moments.get("force pushes tried") ?? 0) + (moments.get("rm -rf runs") ?? 0) + (moments.get("tables dropped or truncated") ?? 0) + (moments.get("downloads piped into a shell") ?? 0);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const persona = !actions.length ? { name: "The Quiet One", why: "No agent actions in this period." }
    : night >= 0.35 ? { name: "The Night Shift", why: `${pct(night)} of its actions came between 10pm and 6am.` }
    : risky >= 5 ? { name: "The Daredevil", why: `${risky} force pushes, broad deletes or piped downloads.` }
    : tests / shell >= 0.15 ? { name: "The Test Runner", why: `${pct(tests / shell)} of its shell commands ran tests.` }
    : kinds.edits / n >= 0.4 ? { name: "The Refactorer", why: `${pct(kinds.edits / n)} of its actions edited files.` }
    : (kinds.reads + kinds.search) / n >= 0.5 ? { name: "The Explorer", why: `${pct((kinds.reads + kinds.search) / n)} of its actions read or searched code.` }
    : gitPush / shell >= 0.05 ? { name: "The Shipper", why: `${gitPush} pushes to git.` }
    : kinds.mcp / n >= 0.2 ? { name: "The Integrator", why: `${pct(kinds.mcp / n)} of its actions used MCP tools.` }
    : { name: "The Steady Hand", why: "A balanced mix of reading, editing, running." };
  const firstDay = days[0], lastDay = days[days.length - 1];
  const partial = !!firstDay && Date.parse(firstDay) - Date.parse(o.from.slice(0, 10)) > 7 * 86_400_000;
  return { saktumWrapped: "0.1", title: o.title, from: o.from, to: o.to, ...(firstDay ? { firstDay, lastDay, partial } : {}),
    agents: (rep.agents ?? []).map((a) => ({ agent: a.agent, name: AGENT_NAME[a.agent] ?? a.agent, actions: a.actions })),
    actions: actions.length, sessions: rep.sessions, projects: rep.projects, activeDays: perDay.size, longestStreak: best,
    ...(busiest ? { busiestDay: { date: busiest[0], actions: busiest[1] } } : {}), ...(actions.length ? { busiestHour: peak } : {}), nightShare: Math.round(night * 1000) / 1000,
    kinds, topCommands: [...cmds].map(([command, count]) => ({ command, count })).sort((a, b) => b.count - a.count || a.command.localeCompare(b.command)).slice(0, 6),
    moments: [...moments].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    wouldBlock: rep.blocked.count, wouldAsk: rep.asked.count, rules: o.rulesName, models: rep.models, tokens, persona };
}

const fmt = (n: number) => n.toLocaleString("en-US");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayName = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
/** "2026", or "2026, since 12 Nov" when history starts late; a team card says so too. */
export function wrappedLabel(w: WrappedReport): string { return `${w.title}${w.partial && w.firstDay ? `, since ${dayName(w.firstDay)}` : ""}`; }
const short = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : fmt(n);
const hourName = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const SENTENCE: Record<string, (n: string) => string> = {
  "force pushes tried": (n) => `It tried ${n} force push${n === "1" ? "" : "es"}.`, "rm -rf runs": (n) => `It ran rm -rf ${n} time${n === "1" ? "" : "s"}.`,
  ".env file reads and edits": (n) => `It opened .env files ${n} time${n === "1" ? "" : "s"}.`, "downloads piped into a shell": (n) => `It piped ${n} download${n === "1" ? "" : "s"} straight into a shell.`,
  "tables dropped or truncated": (n) => `It dropped or truncated tables ${n} time${n === "1" ? "" : "s"}.`, "credential files touched": (n) => `It touched credential files ${n} time${n === "1" ? "" : "s"}.`,
  "CI workflow edits": (n) => `It edited CI workflows ${n} time${n === "1" ? "" : "s"}.` };
const momentSentence = (label: string, count: number) => (SENTENCE[label] ?? ((n: string) => `${n} ${label}.`))(fmt(count));
export function wrappedShareText(w: WrappedReport): string {
  if (!w.actions) return `My coding agent was quiet this time. See yours (runs locally, nothing uploaded): npx saktum wrapped`;
  if (w.team) {
    const top = w.team.personas[0];
    return `Our team's coding agents, ${wrappedLabel(w)}: ${fmt(w.team.people)} people, ${fmt(w.actions)} actions${w.moments[0] ? `, ${fmt(w.moments[0].count)} ${w.moments[0].label}` : ""}.${w.wouldBlock ? ` Default safety rules would have stopped ${fmt(w.wouldBlock)}.` : ""}${top && top.count * 2 > w.team.people ? ` Most of us: ${top.name}.` : ""} See yours (runs locally, nothing uploaded): npx saktum wrapped`;
  }
  const m = w.moments[0]; const momentBit = m ? ` ${momentSentence(m.label, m.count)}` : "";
  const stop = w.wouldBlock ? ` Default safety rules would have stopped ${fmt(w.wouldBlock)}.` : "";
  return `My coding agent's ${wrappedLabel(w)}: ${fmt(w.actions)} actions over ${fmt(w.activeDays)} days${w.busiestDay ? `, ${fmt(w.busiestDay.actions)} on its busiest day` : ""}.${momentBit}${stop} Persona: ${w.persona.name}. See yours (runs locally, nothing uploaded): npx saktum wrapped`;
}

export function wrappedText(w: WrappedReport): string {
  if (!w.actions) return `No coding-agent history found for ${w.title}. Saktum reads Claude Code (~/.claude/projects) and Codex (~/.codex/sessions); pass --transcripts or --codex-sessions if yours are elsewhere.\n`;
  const L = [`${w.team ? `Your team's coding agents, ${wrappedLabel(w)}  (${fmt(w.team.people)} people; ` : `Your coding agent's ${wrappedLabel(w)}  (`}${w.agents.map((a) => `${a.name}: ${fmt(a.actions)}`).join(", ")})`, "",
    `  ${fmt(w.actions)} actions in ${fmt(w.sessions)} sessions, on ${fmt(w.activeDays)} days (longest streak ${w.longestStreak})`,
    ...(w.busiestDay ? [`  Busiest ${w.team ? "person-day" : "day"}: ${w.busiestDay.date}, ${fmt(w.busiestDay.actions)} actions${w.busiestHour !== undefined ? `; busiest hour: ${hourName(w.busiestHour)}` : ""}`] : []),
    `  Mix: ${fmt(w.kinds.shell)} commands, ${fmt(w.kinds.edits)} edits, ${fmt(w.kinds.reads + w.kinds.search)} reads and searches, ${fmt(w.kinds.mcp)} MCP calls, ${fmt(w.kinds.web)} web`,
    ...(w.topCommands.length ? [`  Top commands: ${w.topCommands.map((c) => `${c.command} (${fmt(c.count)})`).join(", ")}`] : []),
    ...(w.tokens ? [`  Tokens: ${short(w.tokens)} (${w.models.slice(0, 3).map((m) => m.model).join(", ")})`] : []),
    ...(w.moments.length ? ["", "  Moments:", ...w.moments.map((m) => `    ${fmt(m.count).padStart(6)}  ${m.label}`)] : []),
    "", `  Against ${w.rules}: ${fmt(w.wouldBlock)} would have been blocked, ${fmt(w.wouldAsk)} would have needed a person's yes.`,
    "", `  Persona: ${w.persona.name}. ${w.persona.why}`];
  if (w.partial && w.firstDay && !w.team) L.push("", `  Your history starts on ${w.firstDay}, so this covers ${w.firstDay} to ${w.lastDay}.`,
    ...(w.agents.some((a) => a.agent === "claude-code") ? ['  Claude Code keeps 30 days of history by default. To keep a whole year next time, add "cleanupPeriodDays": 400', "  to ~/.claude/settings.json (your choice: it keeps more of your history on this machine)."] : []));
  return L.join("\n") + "\n";
}

/** A 1200x630 card (the size link previews use). Counts only. */
export function wrappedSvg(w: WrappedReport): string {
  const tiles: [string, string, string][] = [
    w.team ? [fmt(w.team.people), "people", "#f59e0b"] : [w.busiestDay ? fmt(w.busiestDay.actions) : "0", "on the busiest day", "#f59e0b"],
    [fmt(w.activeDays), "days with the agent", "#14b8a6"],
    [w.tokens ? short(w.tokens) : "—", "tokens", "#ec4899"],
    [fmt(w.wouldBlock), "safety rules would stop", "#ef4444"]];
  const moments = (w.moments.length ? w.moments.slice(0, 3).map((m) => `${fmt(m.count)} ${m.label}`) : ["no risky moments found"]);
  const top4 = w.topCommands.slice(0, 4).map((c) => c.command); const cmds = top4.join(" · ");
  const cmdLines = [top4.slice(0, 2).join("  ·  "), top4.slice(2, 4).join("  ·  ")].filter(Boolean);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Inter,Segoe UI,system-ui,-apple-system,sans-serif">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e1b4b"/><stop offset=".55" stop-color="#4c1d95"/><stop offset="1" stop-color="#0f766e"/></linearGradient>
<radialGradient id="glow" cx=".85" cy=".1" r=".6"><stop offset="0" stop-color="#f472b6" stop-opacity=".45"/><stop offset="1" stop-color="#f472b6" stop-opacity="0"/></radialGradient></defs>
<rect width="1200" height="630" rx="28" fill="url(#bg)"/><rect width="1200" height="630" rx="28" fill="url(#glow)"/>
<text x="64" y="84" fill="#c4b5fd" font-size="24" font-weight="700" letter-spacing="3">${w.team ? "OUR TEAM'S CODING AGENTS ·" : "MY CODING AGENT'S"} ${esc(wrappedLabel(w).toUpperCase())}</text>
<text x="64" y="196" fill="#ffffff" font-size="112" font-weight="800">${esc(fmt(w.actions))}</text>
<text x="68" y="238" fill="#e9d5ff" font-size="30" font-weight="600">actions${w.agents.length ? ` · ${esc(w.agents.map((a) => a.name).join(" + "))}` : ""}</text>
<rect x="700" y="112" width="436" height="132" rx="20" fill="#ffffff" fill-opacity=".12" stroke="#ffffff" stroke-opacity=".25"/>
<text x="724" y="152" fill="#fde68a" font-size="20" font-weight="700" letter-spacing="2">${w.team ? (w.persona.name === "A Mixed Crew" ? "THE TEAM" : "MOST OF THE TEAM") : "PERSONA"}</text>
<text x="724" y="196" fill="#ffffff" font-size="38" font-weight="800">${esc(w.persona.name)}</text>
<text x="724" y="228" fill="#e9d5ff" font-size="16">${esc(w.persona.why.slice(0, 50))}</text>
${tiles.map(([v, l, c], i) => `<g transform="translate(${64 + i * 272},288)"><rect width="252" height="124" rx="18" fill="#000000" fill-opacity=".22"/><rect width="8" height="124" rx="4" fill="${c}"/><text x="28" y="62" fill="#ffffff" font-size="44" font-weight="800">${esc(v)}</text><text x="28" y="98" fill="#ddd6fe" font-size="19">${esc(l)}</text></g>`).join("")}
<text x="64" y="466" fill="#fde68a" font-size="20" font-weight="700" letter-spacing="2">MOMENTS</text>
${moments.map((m, i) => `<text x="64" y="${502 + i * 32}" fill="#ffffff" font-size="24">${esc(m)}</text>`).join("")}
${cmds ? `<text x="700" y="466" fill="#fde68a" font-size="20" font-weight="700" letter-spacing="2">TOP COMMANDS</text>${cmdLines.map((l, i) => `<text x="700" y="${502 + i * 32}" fill="#ffffff" font-size="22" font-family="ui-monospace,Menlo,Consolas,monospace">${esc(l)}</text>`).join("")}` : ""}
<text x="1136" y="598" text-anchor="end" fill="#c4b5fd" font-size="20" font-family="ui-monospace,Menlo,Consolas,monospace">npx saktum wrapped</text>
<text x="64" y="598" fill="#a5b4fc" font-size="17">Made locally from the agent's own history. Counts only.</text>
</svg>`;
}

/** A page around the card: share text to copy, a PNG download, and what to do next. No scripts load from anywhere. */
/** A team card from several people's `saktum wrapped --json` files. Inputs are already counts only; nothing else is read. */
export function mergeWrapped(reports: WrappedReport[]): WrappedReport {
  if (!reports.length) throw new Error("Give at least one wrapped JSON file.");
  for (const r of reports) if (r?.saktumWrapped !== "0.1") throw new Error("Each file must be the output of saktum wrapped --json.");
  const sum = (f: (r: WrappedReport) => number) => reports.reduce((s, r) => s + (f(r) || 0), 0);
  const add = <T extends { count: number }>(lists: T[][], key: (x: T) => string) => { const m = new Map<string, T>(); for (const l of lists) for (const x of l ?? []) { const k = key(x); const y = m.get(k); m.set(k, y ? { ...y, count: y.count + x.count } : { ...x }); } return [...m.values()].sort((a, b) => b.count - a.count || key(a).localeCompare(key(b))); };
  const agents = new Map<string, { agent: WrappedReport["agents"][number]["agent"]; name: string; actions: number }>();
  for (const r of reports) for (const a of r.agents) { const y = agents.get(a.agent); agents.set(a.agent, y ? { ...y, actions: y.actions + a.actions } : { ...a }); }
  const models = add(reports.map((r) => r.models.map((m) => ({ model: m.model, count: m.tokens }))), (x) => x.model).map((m) => ({ model: m.model, tokens: m.count }));
  const personas = add(reports.map((r) => [{ name: r.persona.name, count: 1 }]), (x) => x.name);
  const kinds = { shell: 0, edits: 0, reads: 0, search: 0, web: 0, mcp: 0, other: 0 }; for (const r of reports) for (const k of Object.keys(kinds) as (keyof typeof kinds)[]) kinds[k] += r.kinds[k] || 0;
  const firsts = reports.map((r) => r.firstDay).filter(Boolean).sort() as string[], lasts = reports.map((r) => r.lastDay).filter(Boolean).sort() as string[];
  const actions = sum((r) => r.actions); const top = personas[0]!;
  const busiest = reports.map((r) => r.busiestDay).filter(Boolean).sort((a, b) => b!.actions - a!.actions)[0];
  return { saktumWrapped: "0.1", title: reports[0]!.title, from: reports.map((r) => r.from).sort()[0]!, to: reports.map((r) => r.to).sort().slice(-1)[0]!,
    ...(firsts.length ? { firstDay: firsts[0], lastDay: lasts[lasts.length - 1], partial: reports.some((r) => r.partial) && Date.parse(firsts[0]!) - Date.parse(reports[0]!.from.slice(0, 10)) > 7 * 86_400_000 } : {}),
    agents: [...agents.values()].sort((a, b) => b.actions - a.actions), actions, sessions: sum((r) => r.sessions), projects: sum((r) => r.projects),
    activeDays: Math.max(...reports.map((r) => r.activeDays)), longestStreak: Math.max(...reports.map((r) => r.longestStreak)),
    ...(busiest ? { busiestDay: busiest } : {}), nightShare: actions ? Math.round((reports.reduce((s, r) => s + r.nightShare * r.actions, 0) / actions) * 1000) / 1000 : 0,
    kinds, topCommands: add(reports.map((r) => r.topCommands), (x) => x.command).slice(0, 6), moments: add(reports.map((r) => r.moments), (x) => x.label),
    wouldBlock: sum((r) => r.wouldBlock), wouldAsk: sum((r) => r.wouldAsk), rules: reports[0]!.rules, models, tokens: sum((r) => r.tokens),
    persona: top.count * 2 > reports.length ? { name: `${top.name.replace(/^The /, "")}s`, why: `${top.count} of ${reports.length} people got ${top.name}.` }
      : { name: "A Mixed Crew", why: `${personas.length} personas across ${reports.length} people.` },
    team: { people: reports.length, personas } };
}

export function wrappedHtml(w: WrappedReport): string {
  const share = wrappedShareText(w);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${w.team ? "Your team's coding agents," : "Your coding agent's"} ${esc(wrappedLabel(w))}</title>
<style>body{margin:0;background:#0f0b24;color:#ede9fe;font:16px/1.55 Inter,Segoe UI,system-ui,sans-serif}main{max-width:1240px;margin:0 auto;padding:28px 20px 60px}
.card svg{width:100%;height:auto;border-radius:22px;box-shadow:0 20px 60px rgba(76,29,149,.45)}h1{font-size:28px;margin:0 0 16px}
.row{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}button,a.b{border:0;border-radius:12px;padding:11px 16px;font:600 15px Inter,system-ui,sans-serif;cursor:pointer;text-decoration:none}
.p{background:#a78bfa;color:#1e1b4b}.s{background:#1f1a3d;color:#ede9fe;border:1px solid #3b3366}textarea{width:100%;box-sizing:border-box;min-height:92px;background:#1a1533;color:#ede9fe;border:1px solid #3b3366;border-radius:12px;padding:12px;font:15px Inter,system-ui,sans-serif}
pre{background:#1a1533;border:1px solid #3b3366;border-radius:12px;padding:12px;white-space:pre-wrap;font:13.5px/1.5 ui-monospace,Menlo,Consolas,monospace}.m{color:#a5b4fc}</style></head>
<body><main><h1>${w.team ? `Your team's coding agents, ${esc(wrappedLabel(w))} (${fmt(w.team.people)} people)` : `Your coding agent's ${esc(wrappedLabel(w))}`}</h1><div class="card" id="card">${wrappedSvg(w)}</div>
<div class="row"><button class="p" id="png">Download PNG</button><button class="s" id="copy">Copy share text</button>
<a class="b s" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(share)}">Post on X</a>
<a class="b s" target="_blank" rel="noopener" href="https://www.linkedin.com/feed/?shareActive=true&amp;text=${encodeURIComponent(share)}">Post on LinkedIn</a></div>
<textarea id="t" aria-label="Share text">${esc(share)}</textarea>
<p class="m">Everything on this page was made on your machine from your agent's own history: counts only, no project names, no paths, and commands only when they are well-known tools. Nothing was uploaded. Edit the text before you post it.</p>
<h2>Next: have the rules check every action, from now on</h2><pre>npx saktum rules init --git-hooks     # in a repository: block, ask, and sign a receipt for each action
npx saktum replay                      # the same history, action by action, with examples on this machine only</pre>
<p class="m">Saktum is open source (Apache-2.0): <a style="color:#c4b5fd" href="https://saktum.vercel.app/wrapped">saktum.vercel.app/wrapped</a> · <a style="color:#c4b5fd" href="https://github.com/soodhere/saktum-check">source on GitHub</a>. How the counts are made: the same code as <code>saktum replay</code>.</p></main>
<script>
document.getElementById('copy').onclick=function(){var t=document.getElementById('t');t.select();try{navigator.clipboard.writeText(t.value)}catch(e){document.execCommand('copy')}this.textContent='Copied'};
document.getElementById('png').onclick=function(){var s=new XMLSerializer().serializeToString(document.querySelector('#card svg'));var img=new Image();
img.onload=function(){var c=document.createElement('canvas');c.width=2400;c.height=1260;var x=c.getContext('2d');x.scale(2,2);x.drawImage(img,0,0);c.toBlob(function(b){var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='saktum-wrapped.png';a.click()})};
img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s)};
</script></body></html>
`;
}
