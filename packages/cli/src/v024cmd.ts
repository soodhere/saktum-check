// v0.24 commands: check another agent's identity (agent cards). More v0.24 commands register here as they land.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import type { Command } from "commander";
import { loadOrCreateKey, signDocument, verifyDocument } from "@saktum/sign";
import {
  checkAgentCard, verifyCardSignatures, sanitizeText, attestationValidity, attestationBadgeSvg, buildAttestation, withValidity, reviewAnswers, reviewMarkdown, pilotHealth, frameworkMap, frameworksMarkdown, siemEvents, siemLine, ENGINE_VERSION, parseClaudeTranscript, replayActions, replayText, replayMarkdown, parseRepoRules, type ReplayAction, type ReplayUsage,
  isAction, DEFAULT_RULES_YAML, type AgentCardReport, type JwkSet, type Attestation, type Result, type ReviewInputs, type ReviewPackManifest
} from "@saktum/testkit-core";
import { renderPacket } from "@saktum/report";
import { evidenceStore } from "./store.js";
import { gather, mandateEntry } from "./v023cmd.js";
import { DIFF_FLAGS, patchIdOf } from "./v022cmd.js";
import { loadRules, findRules, pauseFile } from "./hooks.js";
import { readdirSync, statSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { checkCommits, type CommitInfo } from "@saktum/testkit-core";

const MAX = 512 * 1024;
async function getJson(url: string): Promise<{ json: unknown; finalUrl: string } | { error: string }> {
  if (!/^https?:\/\//i.test(url)) return { error: "only http and https addresses can be read" };
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, redirect: "follow", signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { error: `HTTP ${r.status}` };
    const text = await r.text(); if (text.length > MAX) return { error: "larger than 512 KB" };
    return { json: JSON.parse(text), finalUrl: r.url || url };
  } catch (e) { return { error: sanitizeText((e as Error).message, 120) }; }
}
/** Read an agent card from a file, a card address, or an agent's site (then /.well-known/agent-card.json, then agent.json). */
export async function fetchAgentCard(target: string): Promise<{ card?: unknown; servedFrom?: string; error?: string }> {
  if (existsSync(target)) { try { return { card: JSON.parse(readFileSync(target, "utf8")) }; } catch { return { error: "the file is not JSON" }; } }
  let u: URL; try { u = new URL(target); } catch { return { error: "not a file or an http(s) address" }; }
  const tries = u.pathname === "/" || u.pathname === "" ? [`${u.origin}/.well-known/agent-card.json`, `${u.origin}/.well-known/agent.json`] : [u.toString()];
  let last = "";
  for (const t of tries) { const r = await getJson(t); if ("json" in r) return { card: r.json, servedFrom: r.finalUrl }; last = `${t}: ${r.error}`; }
  return { error: last };
}
/** Check a card end to end: fetch it, fetch any signing key sets it points to (https only), verify, grade. */
export async function checkCardTarget(target: string): Promise<AgentCardReport | { error: string }> {
  const f = await fetchAgentCard(target); if (f.error || f.card === undefined) return { error: f.error ?? "no card" };
  const card = (f.card && typeof f.card === "object" ? f.card : {}) as Record<string, unknown>;
  const keySets: Record<string, JwkSet> = {};
  for (const s of Array.isArray(card.signatures) ? (card.signatures as { protected?: string }[]) : []) {
    try { const h = JSON.parse(Buffer.from(String(s.protected ?? ""), "base64url").toString("utf8")) as { jku?: string };
      if (h.jku && /^https:\/\//i.test(h.jku) && !keySets[h.jku]) { const r = await getJson(h.jku); if ("json" in r && Array.isArray((r.json as JwkSet).keys)) keySets[h.jku] = r.json as JwkSet; } } catch { /* reported by the verifier */ }
  }
  return checkAgentCard(f.card, { source: target, ...(f.servedFrom ? { servedFrom: f.servedFrom } : {}), signatures: verifyCardSignatures(card, keySets) });
}
export function cardText(r: AgentCardReport): string {
  const s = r.signatures;
  const out = [`Agent card: ${r.name}${r.provider ? ` (provider: ${r.provider})` : ""}  grade ${r.grade} (${r.score}/100)`,
    `  ${r.servedFrom ? `served from ${r.servedFrom}` : `read from ${r.source}`}${r.url ? ` · endpoint ${r.url}` : ""}`,
    `  signatures: ${s.count ? `${s.verified} of ${s.count} verified${s.failed ? `, ${s.failed} FAILED` : ""}` : "none"}${r.brand ? ` · claims ${r.brand.claimed}: ${r.brand.domainMatches ? "on its domain" : "NOT on its domain"}` : ""}`, "",
    r.findings.length ? "Findings:" : "No findings."];
  for (const f of r.findings) out.push(`  ${f.severity === "high" ? "✗" : f.severity === "medium" ? "!" : "·"} [${f.severity}] ${f.title}: ${f.detail}\n      Fix: ${f.fix}`);
  out.push("", "Read only: the card (and any signing key set it names) was fetched; the agent itself was not called.");
  return out.join("\n") + "\n";
}

/** Set the rules' mode line (observe | enforce), keeping everything else as it is. */
export function setMode(yaml: string, mode: string): string {
  return /^mode:[ \t]*\w+/m.test(yaml) ? yaml.replace(/^mode:[ \t]*\w+/m, `mode: ${mode}`) : `mode: ${mode}\n${yaml}`;
}
function setRepoMode(dir: string, mode: string): boolean {
  const f = join(dir, ".saktum", "agents.yml"); if (!existsSync(f)) return false;
  writeFileSync(f, setMode(readFileSync(f, "utf8"), mode)); return true;
}
const spawnSyncGit = (args: string[], cwd: string) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 200_000_000 });
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export function registerV024(program: Command, h: { setExit: (n: number) => void }): void {
  program.command("attest-status").description("Is an attestation still valid? Days left, and an updated badge; exit 1 once it has lapsed (for CI)")
    .argument("<attestation>", "an attestation (saktum attest)").option("--badge <file>", "write the README badge (SVG)").option("--warn-days <n>", "warn within this many days of lapsing", "30")
    .option("--json", "JSON", false)
    .action((file: string, o: { badge?: string; warnDays: string; json: boolean }) => {
      const att = JSON.parse(readFileSync(file, "utf8")) as Attestation & { validUntil?: string };
      const v = verifyDocument(att as never); if (!v.valid) { process.stdout.write(`${sanitizeText(file)}: the signature is not valid (${v.reason}).\n`); h.setExit(2); return; }
      const st = attestationValidity(att, new Date(), Number(o.warnDays));
      if (o.badge) writeFileSync(o.badge, attestationBadgeSvg(att));
      if (o.json) process.stdout.write(JSON.stringify({ ...st, server: att.subject.server, signer: v.kid }, null, 2) + "\n");
      else process.stdout.write(st.state === "no-expiry" ? `${att.subject.server}: no expiry date (made before v0.24); re-attest to add one.\n`
        : st.state === "expired" ? `${att.subject.server}: EXPIRED ${-st.daysLeft!} day(s) ago (valid until ${st.validUntil!.slice(0, 10)}). Re-attest: saktum check ... && saktum attest saktum-report.json\n`
        : `${att.subject.server}: valid for ${st.daysLeft} more day(s), until ${st.validUntil!.slice(0, 10)}${st.state === "renew" ? ". Renew soon." : "."}\n`);
      h.setExit(st.state === "expired" ? 1 : 0);
    });

  const receiptsCmd = program.commands.find((c) => c.name() === "receipts");
  receiptsCmd?.command("siem").description("Receipts as SIEM events (v0.24): CEF (ArcSight, QRadar, Sentinel), Splunk HTTP Event Collector JSON, or NDJSON (Datadog, Elastic); one event per receipt, no argument values")
    .argument("<logs...>", "receipt logs (.jsonl) or folders of them").option("--format <f>", "cef, splunk or ndjson", "ndjson").option("--out <file>", "write here (default: standard output)")
    .action((files: string[], o: { format: string; out?: string }) => {
      if (!["cef", "splunk", "ndjson"].includes(o.format)) throw new Error("--format must be cef, splunk or ndjson.");
      const store = evidenceStore(); const lines: string[] = []; let bad = 0;
      for (const l of store.list({ paths: files })) { const v = store.read(l); if (!v.verifiedOk) bad++;
        for (const ev of siemEvents(v.entries, { log: l.id, verified: v.verifiedOk })) lines.push(siemLine(ev, o.format as "cef", ENGINE_VERSION)); }
      const text = lines.length ? lines.join("\n") + "\n" : "";
      if (o.out) { writeFileSync(o.out, text); process.stdout.write(`${lines.length} event(s) written to ${sanitizeText(o.out)} (${o.format})${bad ? `; ${bad} log(s) do not verify and are marked` : ""}.\n`); }
      else process.stdout.write(text);
      h.setExit(bad ? 1 : 0);
    });

  program.command("replay").description("What your coding agent already did, checked against the rules: reads Claude Code and Codex history on this machine, uploads nothing")
    .option("--days <n>", "how far back", "30").option("--since <date>", "from this date (overrides --days)")
    .option("--project <dir>", "only actions in this folder (and below)").option("--rules <file>", "rules to check against (default: this repository's, else the default rules)")
    .option("--agent <name>", "claude-code, codex or all", "all")
    .option("--transcripts <dir>", "where Claude Code keeps its history (default: ~/.claude/projects)").option("--codex-sessions <dir>", "where Codex keeps its history (default: ~/.codex/sessions)")
    .option("--json", "JSON report", false).option("--markdown", "counts only, to share", false).option("--no-details", "leave out the examples")
    .action(async (o: { days: string; since?: string; project?: string; rules?: string; agent: string; transcripts?: string; codexSessions?: string; json: boolean; markdown: boolean; details: boolean }) => {
      const now = Date.now(); const since = o.since ? Date.parse(o.since) : now - Number(o.days) * 86_400_000;
      if (!Number.isFinite(since)) throw new Error("--since must be a date, for example 2026-11-01.");
      const { collectHistory } = await import("./v025cmd.js");
      const hist = collectHistory({ since, transcripts: o.transcripts, codexSessions: o.codexSessions, agent: o.agent });
      if (!hist.read.length) { process.stdout.write(`No coding-agent history found (${hist.missing.map((m) => `${m.agent}: ${sanitizeText(m.dir, 120)}`).join("; ")}). Pass --transcripts or --codex-sessions if yours is elsewhere.\n`); return; }
      let actions: ReplayAction[] = hist.actions; const usage: ReplayUsage[] = hist.usage;
      if (o.project) { const p = resolve(o.project).replace(/\\/g, "/"); actions = actions.filter((a) => a.cwd.replace(/\\/g, "/").startsWith(p)); }
      const loaded = loadRules(o.project ? resolve(o.project) : process.cwd(), o.rules ? { rules: o.rules } : {});
      const rules = loaded?.rules ?? parseRepoRules(DEFAULT_RULES_YAML);
      const rulesName = o.rules ? sanitizeText(basename(o.rules), 60) : loaded ? "this repository's rules" : "Saktum's default rules";
      const rep = replayActions(actions, rules, { from: new Date(since).toISOString(), to: new Date(now).toISOString(), rulesName, usage });
      process.stdout.write(o.json ? JSON.stringify(rep, null, 2) + "\n" : o.markdown ? replayMarkdown(rep) : replayText(rep, { details: o.details }));
    });

  const listCommits = (range: string, dir: string): CommitInfo[] | undefined => {
    const git = (args: string[]) => spawnSyncGit(args, resolve(dir));
    const rl = git(["rev-list", "--reverse", "--parents", range]);
    if (rl.status !== 0) { process.stdout.write(`Could not list ${sanitizeText(range)}: ${sanitizeText((rl.stderr ?? "").split("\n")[0] ?? "", 200)} (in CI, check out with fetch-depth: 0).\n`); h.setExit(2); return undefined; }
    return (rl.stdout ?? "").trim().split("\n").filter(Boolean).map((line) => {
      const [sha, ...parents] = line.split(" "); const merge = parents.length > 1;
      const message = git(["log", "-1", "--format=%B", sha!]).stdout ?? "";
      return { sha: sha!, message, merge, patchId: merge ? "" : patchIdOf(git(["show", "--format=", ...DIFF_FLAGS, sha!]).stdout ?? "", resolve(dir)) };
    });
  };
  const commits = program.command("commits").description("Commits tied to signed receipts (v0.24): find agent-made commits that skipped the Saktum hooks");
  commits.command("check").description("Check that agent-made commits in a range carry a valid Saktum-Receipt trailer (added by the commit-msg git hook); exit 1 if any does not")
    .argument("[range]", "git revision range, for example origin/main..HEAD", "origin/main..HEAD")
    .option("--require <which>", "agent: commits naming a coding agent as co-author; all: every commit", "agent")
    .option("--signers <dids...>", "only these signers count (did:key); default: any valid signature, each signer reported")
    .option("--dir <dir>", "the repository", ".").option("--json", "JSON", false)
    .action((range: string, o: { require: string; signers?: string[]; dir: string; json: boolean }) => {
      if (!["agent", "all"].includes(o.require)) throw new Error("--require must be agent or all.");
      const list = listCommits(range, o.dir); if (!list) return;
      const rep = checkCommits(list, { range, require: o.require as "agent", ...(o.signers ? { signers: o.signers } : {}) });
      if (o.json) process.stdout.write(JSON.stringify(rep, null, 2) + "\n");
      else {
        const label = { ok: "\u2713 signed", missing: "\u2717 no receipt (hooks skipped?)", invalid: "\u2717 receipt does not match the change", "untrusted-signer": "\u2717 signer not trusted", "not-required": "- not an agent commit", merge: "- merge" } as const;
        process.stdout.write([`Commits ${sanitizeText(range)}: ${rep.commits}; ${rep.checked} must carry a receipt (${rep.require === "all" ? "all commits" : "agent-made"}); ${rep.ok} signed, ${rep.failed} not.`, "",
          ...rep.findings.map((f) => `  ${f.sha}  ${label[f.state]}${f.agent ? ` (${sanitizeText(f.agent, 60)})` : ""}  ${sanitizeText(f.subject, 70)}${f.signer && (f.state === "invalid" || f.state === "untrusted-signer") ? ` [${f.signer.slice(0, 24)}...]` : ""}`),
          ...(rep.failed ? ["", "Commits without a valid receipt were made without the Saktum git hooks (for example with --no-verify), or changed after signing. Re-commit with the hooks on: saktum rules init --git-hooks"] : [])].join("\n") + "\n");
      }
      h.setExit(rep.passes ? 0 : 1);
    });
  commits.command("label").description("v0.27: a plain disclosure of which commits in a range were made with AI agents, for release notes or a pull request")
    .argument("[range]", "git revision range", "origin/main..HEAD").option("--dir <dir>", "the repository", ".").option("--out <file>", "write the disclosure (Markdown) to a file").option("--json", "JSON", false)
    .action(async (range: string, o: { dir: string; out?: string; json: boolean }) => {
      const list = listCommits(range, o.dir); if (!list) return;
      const { agentDisclosure } = await import("@saktum/testkit-core");
      const d = agentDisclosure(checkCommits(list, { range, require: "agent" }));
      if (o.out) writeFileSync(o.out, d.text + "\n");
      process.stdout.write(o.json ? JSON.stringify(d, null, 2) + "\n" : `${d.text}\n${o.out ? `Written to ${o.out}.\n` : ""}`);
    });

  program.command("review-pack").description("Build what a buyer's security review asks of an MCP server or agent vendor: signed result and attestation, security packet, answers from evidence, and a signed file list")
    .argument("<result>", "a signed check result (saktum-report.json)").option("--out <dir>", "folder to write", "saktum-review-pack")
    .option("--org <name>", "who prepared it").option("--receipts <paths...>", "receipt logs from running it governed (adds logging answers)")
    .option("--mandate <file>", "the agent's mandate (adds access-control answers)").option("--exposure <file>", "an exposure result (saktum exposure --out)")
    .option("--key <path>", "signing key").option("--valid-days <n>", "attestation validity", "90")
    .option("--ledger <file-or-url>", "v0.27: add the trust profile (Grade, Assurance from who else checked it, Track record) from this ledger")
    .action(async (file: string, o: { out: string; org?: string; receipts?: string[]; mandate?: string; exposure?: string; key?: string; validDays: string; ledger?: string }) => {
      const raw = readFileSync(file, "utf8"); const r = JSON.parse(raw) as Result; const v = verifyDocument(r as never);
      if (!v.valid) { process.stdout.write(`The result's signature is not valid (${v.reason}); a review pack is built only from an unaltered signed result.\n`); h.setExit(2); return; }
      const key = loadOrCreateKey(o.key); const now = new Date().toISOString();
      const x: ReviewInputs = {};
      if (o.receipts?.length) { const store = evidenceStore(); const logs = store.list({ paths: o.receipts }).map((l) => store.read(l)); const acts = logs.flatMap((l) => l.entries.filter(isAction));
        x.receipts = { logs: logs.length, verifiedLogs: logs.filter((l) => l.verifiedOk).length, calls: acts.length, blocked: acts.filter((e) => e.receipt.outcome === "deny" && e.result.code !== "approval-needed").length, asked: acts.filter((e) => e.result.code === "approval-needed" || (e.result.flags ?? []).includes("approval-requested")).length }; }
      if (o.mandate) { const m = mandateEntry(o.mandate); const raw2 = JSON.parse(readFileSync(o.mandate, "utf8")) as { allow?: { approveAbove?: { arg: string; value: number } } };
        if (m) x.mandate = { agent: m.name, ...(m.owner ? { owner: m.owner } : {}), ...(m.servers ? { servers: m.servers } : {}), ...(m.tools ? { tools: m.tools } : {}), destructive: m.destructive, countersigned: Boolean(m.countersigned.present && m.countersigned.valid), expires: m.expires,
          ...(raw2.allow?.approveAbove ? { approveAbove: `${raw2.allow.approveAbove.arg} ${raw2.allow.approveAbove.value}` } : {}) }; }
      if (o.exposure) { const e = JSON.parse(readFileSync(o.exposure, "utf8")) as { machine: string; level: string; servers: unknown[]; governed: number; story?: string }; x.exposure = { machine: e.machine, level: e.level, servers: e.servers.length, governed: e.governed, ...(e.story ? { story: e.story } : {}) }; }
      const subject = sanitizeText(String((r.target.serverInfo as { name?: string } | undefined)?.name ?? r.target.description), 120);
      const att = signDocument(withValidity(buildAttestation(r), Number(o.validDays)), key);
      mkdirSync(o.out, { recursive: true });
      const files: Record<string, string | Buffer> = {
        "saktum-report.json": raw, "attestation.json": JSON.stringify(att, null, 2) + "\n", "badge.svg": attestationBadgeSvg(att),
        "security-packet.html": renderPacket(r, v.kid), "SECURITY-REVIEW.md": reviewMarkdown(subject, reviewAnswers(r, x), { ...(o.org ? { org: o.org } : {}), generatedAt: now }),
        "FRAMEWORKS.md": frameworksMarkdown(subject, frameworkMap(r, x), now)
      };
      if (o.ledger) { const T = await import("@saktum/testkit-core"); const src = o.ledger;
        const text = /^https:\/\//.test(src) ? await (await fetch(src, { headers: { "User-Agent": "saktum" } })).text() : existsSync(src) ? readFileSync(src, "utf8") : "";
        const prof = T.trustProfile(r, T.parseLedger(text), x.receipts ? { receipts: { receipts: x.receipts.calls, allowed: x.receipts.calls - x.receipts.blocked, blocked: x.receipts.blocked, verified: x.receipts.verifiedLogs === x.receipts.logs } } : {});
        x.assurance = `${prof.assurance.level} (${prof.assurance.label})`; files["FRAMEWORKS.md"] = frameworksMarkdown(subject, frameworkMap(r, x), now);
        files["TRUST-PROFILE.md"] = `# Trust profile: ${subject}\n\nThree questions a buyer asks, answered from signed evidence.\n\n\`\`\`\n${T.trustProfileText(prof)}\n\`\`\`\n\n- **Grade**: how good it is; deterministic checks, the same formula for everyone; never bought.\n- **Assurance**: who checked it besides the publisher, computed from the public ledger (L1 self-tested, L2 independently reproduced, L3 accredited review, L4 continuously verified).\n- **Track record**: how it behaved, from signed receipts.\n\nRecheck it yourself: \`npx saktum assurance saktum-report.json --ledger <ledger>\`.\n`; }
      for (const p of o.mandate ? [o.mandate] : []) files[`evidence/${basename(p)}`] = readFileSync(p);
      for (const p of o.exposure ? [o.exposure] : []) files[`evidence/${basename(p)}`] = readFileSync(p);
      for (const l of o.receipts?.length ? evidenceStore().list({ paths: o.receipts }) : []) files[`evidence/receipts/${basename(l.id)}`] = readFileSync(l.id);
      for (const [n, b] of Object.entries(files)) { mkdirSync(join(o.out, n, ".."), { recursive: true }); writeFileSync(join(o.out, n), b); }
      const manifest: ReviewPackManifest = { reviewPackFormat: "0.1", subject, createdAt: now, files: Object.entries(files).map(([name, b]) => ({ name, sha256: sha(b) })).sort((a, b) => a.name.localeCompare(b.name)) };
      writeFileSync(join(o.out, "review-pack.json"), JSON.stringify(signDocument(manifest, key), null, 2) + "\n");
      const ans = reviewAnswers(r, x); const fw = frameworkMap(r, x);
      process.stdout.write(`Review pack for ${subject} in ${o.out}/ (${Object.keys(files).length} files and a signed list of them): ${ans.filter((a) => a.source === "evidence").length} answers from evidence, ${ans.filter((a) => a.source === "vendor").length} left for the vendor; ${fw.filter((f) => f.state !== "vendor").length} of ${fw.length} framework references (NIST AI RMF, ISO/IEC 42001, EU AI Act) supported by evidence.\nSend the folder; anyone can check it with: npx saktum verify-pack ${o.out}\n`);
    });
  program.command("verify-pack").description("Check a review pack: the file list's signature, and every file against its hash").argument("<dir>")
    .action((dir: string) => {
      const mf = ["review-pack.json", "dispute-pack.json", "trust-centre-pack.json", "supplier-pack.json"].find((n) => existsSync(join(dir, n))) ?? "review-pack.json"; // v0.27: dispute packs and trust centres too
      const m = JSON.parse(readFileSync(join(dir, mf), "utf8")) as ReviewPackManifest; const v = verifyDocument(m as never);
      const bad = m.files.filter((f) => !existsSync(join(dir, f.name)) || sha(readFileSync(join(dir, f.name))) !== f.sha256.replace(/^sha256:/, "")).map((f) => f.name); // v0.28: packs written by v0.27 commands tag hashes "sha256:"
      process.stdout.write(v.valid && !bad.length ? `Review pack intact: ${m.files.length} files match the list signed by ${v.kid}.\n` : `Review pack NOT intact: ${!v.valid ? "the file list's signature is not valid" : `changed or missing: ${bad.join(", ")}`}.\n`);
      h.setExit(v.valid && !bad.length ? 0 : 1);
    });

  const pilot = program.command("pilot").description("A design-partner pilot: an organisation baseline on a few repositories, and its health (v0.24)");
  pilot.command("init").description("Set up a pilot: write the organisation rules, add rules and hooks to each repository, and print the next steps")
    .requiredOption("--org <name>", "the organisation").requiredOption("--repos <dirs...>", "pilot repositories (2 or 3 is a good start)")
    .option("--out <dir>", "where to write the pilot files", "saktum-pilot")
    .option("--start <mode>", "observe (record what would be blocked, block nothing; switch later with saktum pilot enforce) or enforce", "observe")
    .action(async (o: { org: string; repos: string[]; out: string; start: string }) => {
      if (!["observe", "enforce"].includes(o.start)) throw new Error("--start must be observe or enforce.");
      const out = resolve(o.out); mkdirSync(out, { recursive: true });
      const orgRules = join(out, "org-rules.yml");
      if (!existsSync(orgRules)) writeFileSync(orgRules, setMode(`# Organisation baseline for the ${sanitizeText(o.org, 80)} pilot. Every repository's rules are merged with this; merging only tightens.\n${DEFAULT_RULES_YAML}`, o.start));
      const { spawnSync } = await import("node:child_process");
      const done: string[] = [];
      for (const d of o.repos) {
        const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, "rules", "init", "--dir", resolve(d), "--cursor", "--git-hooks"], { encoding: "utf8", env: process.env });
        if (r.status === 0) setRepoMode(resolve(d), o.start);
        done.push(`${basename(resolve(d))}: ${r.status === 0 ? `rules (${o.start}), Claude Code and Cursor hooks, git hooks` : `not set up (${sanitizeText((r.stderr || r.stdout).split("\n")[0] ?? "", 120)})`}`);
      }
      const repos = o.repos.map((d) => resolve(d));
      writeFileSync(join(out, "PILOT.md"), `# ${sanitizeText(o.org, 80)} pilot with Saktum\n\nStarted ${new Date().toISOString().slice(0, 10)}. Repositories: ${repos.map((r) => basename(r)).join(", ")}.\n\n## The first 30 minutes\n\n- [x] Organisation rules written: \`${orgRules}\`${o.start === "observe" ? " (observe mode: nothing is blocked yet)" : ""}\n- [x] Rules and hooks added to each repository (commit \`.saktum/\`, \`.claude/settings.json\`, \`.cursor/hooks.json\`)\n- [ ] Each developer: \`export SAKTUM_ORG_RULES=${orgRules}\` (or use \`saktum rules managed\` to turn it on for everyone)\n- [ ] Use Claude Code or Cursor in one repository for 10 minutes, then open the UI:\n      \`saktum ui --repos ${repos.join(" ")} --org-rules ${orgRules}\`\n- [ ] Check this machine's exposure: \`saktum exposure\`\n- [ ] Check the pilot's health: \`saktum pilot status --repos ${repos.join(" ")} --org-rules ${orgRules}\`\n\n${o.start === "observe" ? `## Week 1: observe, then enforce\n\nRules start in observe mode: every decision is recorded, including what would have been blocked, and nothing is blocked. After a week, look at the would-block decisions in \`saktum ui\` (Live), adjust the rules, then switch every pilot repository and the organisation rules to enforce:\n\n\`\`\`\nsaktum pilot enforce --repos ${repos.join(" ")} --org-rules ${orgRules}\n\`\`\`\n\n` : ""}## Each week\n\n- \`saktum team --repos ${repos.join(" ")} --org-rules ${orgRules}\` and close what it lists\n- \`saktum team vault ${repos.join(" ")} --out ${join(out, "vault")}\` to keep every verified receipt in one place\n\n## What success looks like\n\nAll seven health checks pass, agents are used every week, and the team decides whether Saktum's blocks and approvals saved them time or risk.\n`);
      process.stdout.write(`Pilot for ${sanitizeText(o.org, 80)} in ${out}:\n${done.map((x) => `  - ${x}`).join("\n")}\n  - organisation rules: ${orgRules}\n  - plan: ${join(out, "PILOT.md")}\nNext: saktum pilot status --repos ${repos.join(" ")} --org-rules ${orgRules}\n`);
    });
  pilot.command("enforce").description("End the observe week: switch the pilot's organisation rules and every pilot repository's rules to enforce")
    .requiredOption("--repos <dirs...>", "pilot repositories").option("--org-rules <file>", "the pilot's organisation rules")
    .option("--mode <mode>", "enforce, or observe to go back", "enforce")
    .action((o: { repos: string[]; orgRules?: string; mode: string }) => {
      if (!["observe", "enforce"].includes(o.mode)) throw new Error("--mode must be observe or enforce.");
      const out: string[] = [];
      if (o.orgRules) { writeFileSync(o.orgRules, setMode(readFileSync(o.orgRules, "utf8"), o.mode)); out.push(`organisation rules: ${o.mode}`); }
      for (const d of o.repos) out.push(`${basename(resolve(d))}: ${setRepoMode(resolve(d), o.mode) ? o.mode : "no rules found (run saktum pilot init)"}`);
      process.stdout.write(`${out.map((x) => `  - ${x}`).join("\n")}\nCommit .saktum/agents.yml in each repository so every developer gets the change.\n`);
    });
  pilot.command("status").description("The pilot's health: seven checks from the team view, and what is left").option("--repos <dirs...>", "pilot repositories (default: this one)")
    .option("--org-rules <file>", "the pilot's organisation rules").option("--exposure <files...>", "exposure results from other machines").option("--no-machine", "leave out this machine").option("--json", "JSON", false)
    .action((o: { repos?: string[]; orgRules?: string; exposure?: string[]; machine: boolean; json: boolean }) => {
      const g = gather({ ...(o.repos ? { repos: o.repos } : {}), ...(o.orgRules ? { orgRules: o.orgRules } : {}), exposureFiles: o.exposure ?? [], machine: o.machine });
      const ph = pilotHealth(g.team);
      if (o.json) { process.stdout.write(JSON.stringify(ph, null, 2) + "\n"); return; }
      process.stdout.write([`Pilot health: ${ph.passed} of ${ph.total} checks pass. ${g.team.story}`, "", ...ph.checks.map((c) => `  ${c.ok ? "✓" : "✗"} ${c.title} (${c.detail})`), "",
        ...(g.team.gaps.length ? ["To close:", ...g.team.gaps.slice(0, 12).map((x) => `  - ${x}`)] : ["Nothing to close."])].join("\n") + "\n");
    });

  // v0.26: a one-command stop. Every agent action in the repository waits for a person (or is refused with --deny),
  // whatever the rules say and also in observe mode, until resumed. Works through the Saktum hooks.
  const pauseTargets = (repos?: string[]) => (repos?.length ? repos : [process.cwd()]).map((d) => { const r = findRules(resolve(d)); return { dir: resolve(d), root: r?.root }; });
  pilot.command("pause").description("Stop every coding agent in this repository (or --repos) at once: each action waits for a person's yes, or is refused with --deny, until saktum pilot resume (v0.26)")
    .option("--repos <dirs...>", "repositories to pause (default: this one)").option("--deny", "refuse every action instead of asking", false).option("--reason <text>", "why, shown to the agent and in the receipts")
    .action((o: { repos?: string[]; deny: boolean; reason?: string }) => {
      const gitName = spawnSync("git", ["config", "user.name"], { encoding: "utf8" }).stdout?.trim();
      const by = sanitizeText(gitName || userInfo().username || "someone", 60);
      for (const t of pauseTargets(o.repos)) {
        if (!t.root) { process.stdout.write(`${sanitizeText(t.dir, 160)}: no Saktum rules here, so no hooks to pause. Run saktum rules init first.\n`); h.setExit(1); continue; }
        const state = { pause: "0.1", mode: o.deny ? "deny" : "ask", at: new Date().toISOString(), by, ...(o.reason ? { reason: sanitizeText(o.reason, 200) } : {}) };
        mkdirSync(join(t.root, ".saktum"), { recursive: true }); writeFileSync(pauseFile(t.root), JSON.stringify(state, null, 2) + "\n");
        process.stdout.write(`Paused: ${sanitizeText(t.root, 160)}. Every agent action now ${o.deny ? "is refused" : "waits for a person's yes"}, also in observe mode; each decision gets a receipt.\n`);
      }
      process.stdout.write("Resume with: saktum pilot resume. Agents without the Saktum hook (saktum rules init) are not affected.\n");
    });
  pilot.command("resume").description("End a pause: agents follow the rules again (v0.26)").option("--repos <dirs...>", "repositories to resume (default: this one)")
    .action((o: { repos?: string[] }) => {
      for (const t of pauseTargets(o.repos)) {
        const f = t.root ? pauseFile(t.root) : undefined;
        if (!f || !existsSync(f)) { process.stdout.write(`${sanitizeText(t.dir, 160)}: not paused.\n`); continue; }
        rmSync(f); process.stdout.write(`Resumed: ${sanitizeText(t.root!, 160)}. Agents follow the rules again.\n`);
      }
    });

  program.command("check-agent-card").description("Check another agent's claimed identity from its A2A agent card: domain, signature, brand claims and look-alikes (also: saktum check --agent-card <url|file>)")
    .argument("<target>", "an agent's site (its /.well-known/agent-card.json is read), a card address, or a file")
    .option("--json", "JSON", false).option("--fail-on <grade>", "exit 1 at this grade or worse (A-F)")
    .action(async (target: string, o: { json: boolean; failOn?: string }) => {
      const r = await checkCardTarget(target);
      if ("error" in r) { process.stdout.write(`Could not read an agent card from ${sanitizeText(target, 200)}: ${r.error}\n`); h.setExit(2); return; }
      process.stdout.write(o.json ? JSON.stringify(r, null, 2) + "\n" : cardText(r));
      if (o.failOn && "ABCDEF".indexOf(r.grade) >= "ABCDEF".indexOf(o.failOn.toUpperCase())) h.setExit(1);
    });
}
