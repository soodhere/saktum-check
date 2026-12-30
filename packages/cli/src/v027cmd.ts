// v0.27 commands (Rebaseline 23.0): the trust network and trust between companies.
// reproduce, invite, programme, assurance, tester, finding, panel, review, receipts cosign/compare, usage check,
// dispute pack and trust-centre. Everything is a signed file; the public ledger records what people choose to submit.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { randomBytes } from "node:crypto";
import type { Command } from "commander";
import { loadOrCreateKey, signDocument, verifyDocument, sha256Tag } from "@saktum/sign";
import { parseTarget, type Target } from "@saktum/transports";
import {
  runTrustCheck, loadPackDir, loadEmbeddedPacks, sanitizeText, parseLedger, DEFAULT_LEDGER_URL, parseReceiptLog, verifyReceiptLog, summariseReceipts,
  buildReproduction, createInvitation, checkInvitation, createProgramme, checkNetworkStatement, trustProfile, trustProfileText, testerReputation,
  commitFinding, revealFinding, respondToFinding, findingStatus, findingsDue, drawPanel, openPanel, castVote, tallyPanel, decidePanel, createReview,
  cosignLog, compareReceiptLogs, checkUsageStatement, disputeSummary, trustCentreData, trustCentreHtml,
  type Result, type Invitation, type FindingFile, type FindingCommit, type PanelOpen, type Agreement
} from "@saktum/testkit-core";

const collect = (v: string, acc: string[]) => [...acc, v];
const readJson = <T>(f: string): T => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch (e) { throw new Error(`Could not read ${f}: ${(e as Error).message}`); } };
const write = (f: string, x: unknown) => writeFileSync(f, JSON.stringify(x, null, 2) + "\n");
async function ledgerText(src: string): Promise<string> {
  if (/^https:\/\//.test(src)) { const r = await fetch(src, { headers: { "User-Agent": "saktum" } }); if (!r.ok) throw new Error(`Could not read the ledger (HTTP ${r.status})`); return r.text(); }
  return existsSync(src) ? readFileSync(src, "utf8") : "";
}
const entriesOf = async (src: string) => parseLedger(await ledgerText(src));
const SUBMIT = (f: string) => `Add it to a ledger:  saktum ledger append ${f} --ledger <file>\nOr to the public ledger: open an issue at https://github.com/soodhere/saktum-index/issues/new?template=statement.yml and paste the file.`;
const receiptsSummary = (paths: string[]) => { if (!paths.length) return undefined; const all = paths.flatMap((p) => parseReceiptLog(readFileSync(p, "utf8")));
  const s = summariseReceipts(all) as { calls?: number; allowed?: number; denied?: number; blocked?: number };
  return { receipts: all.length, allowed: s.allowed ?? all.filter((e) => e.receipt.outcome === "allow").length, blocked: s.denied ?? s.blocked ?? all.filter((e) => e.receipt.outcome === "deny").length, verified: paths.every((p) => verifyReceiptLog(parseReceiptLog(readFileSync(p, "utf8"))).ok) }; };
const sha = (b: string | Buffer) => sha256Tag(typeof b === "string" ? Buffer.from(b) : b);

/** Write a folder with a signed list of its files (checked by `saktum verify-pack`). */
export function writePack(dir: string, manifestName: string, subject: string, files: Record<string, string | Buffer>, key: ReturnType<typeof loadOrCreateKey>) {
  mkdirSync(dir, { recursive: true });
  for (const [n, b] of Object.entries(files)) { mkdirSync(join(dir, n, ".."), { recursive: true }); writeFileSync(join(dir, n), b); }
  const manifest = { reviewPackFormat: "0.1", kind: manifestName.replace(/\.json$/, ""), subject, createdAt: new Date().toISOString(), files: Object.entries(files).map(([name, b]) => ({ name, sha256: sha(b) })).sort((a, b) => a.name.localeCompare(b.name)) };
  writeFileSync(join(dir, manifestName), JSON.stringify(signDocument(manifest, key), null, 2) + "\n");
}

export function registerV027(program: Command, h: { setExit: (n: number) => void; bundledPacks: string }) {
  const packs = (dir?: string) => dir ? loadPackDir(dir) : existsSync(h.bundledPacks) ? loadPackDir(h.bundledPacks) : loadEmbeddedPacks();

  // ------------------------------------------------------------ reproduce
  program.command("reproduce")
    .description("Rerun a publisher's signed check result yourself and sign what you saw: the basis of independent assurance (L2)")
    .argument("<original>", "the publisher's signed result (saktum-report.json)")
    .argument("[target...]", "where to rerun: a URL, or -- then the command that starts the server (default: the original's URL)")
    .option("--mine <file>", "use a rerun you already made (a signed result) instead of running now")
    .option("--invitation <file>", "the owner's signed testing invitation (needed for active checks)")
    .option("--active", "rerun active checks too (only with an invitation that allows them)", false)
    .option("--programme <id>", "the sponsored programme this reproduction is part of (labelled; never changes the grade)")
    .option("--organisation <name>", "your organisation, so assurance can tell if you are independent of the publisher")
    .option("--packs <dir>", "check packs (default: built-in; must match the original's)")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--key <path>", "your signing key (not the publisher's)").option("--out <file>", "reproduction to write", "saktum-reproduction.json")
    .option("--rerun-out <file>", "your signed rerun", "saktum-rerun.json")
    .action(async (origFile: string, targetParts: string[], o: { mine?: string; invitation?: string; active: boolean; programme?: string; organisation?: string; packs?: string; env: string[]; key?: string; out: string; rerunOut: string }) => {
      const original = readJson<Result>(origFile); const key = loadOrCreateKey(o.key);
      const vo = verifyDocument(original as never);
      if (!vo.valid) { process.stdout.write(`The original result's signature is not valid (${vo.reason}). Reproduce only an unaltered signed result.\n`); h.setExit(2); return; }
      if (vo.kid === key.kid) { process.stdout.write("This result is signed with your own key: a reproduction must come from someone other than the original's signer (use your own key, --key).\n"); h.setExit(2); return; }
      const inv = o.invitation ? readJson<Invitation>(o.invitation) : undefined;
      if (inv) { const ci = checkInvitation(inv, key.kid); if (!ci.ok) { process.stdout.write(`Invitation refused: ${ci.reason}.\n`); h.setExit(2); return; } }
      if (o.active && !inv?.active) { process.stdout.write("Active checks need an invitation from the owner that allows them (--invitation). Passive checks run against anything.\n"); h.setExit(2); return; }
      let mine: Result;
      if (o.mine) mine = readJson<Result>(o.mine);
      else {
        const parts = targetParts.length ? targetParts : inv?.sandbox ? [inv.sandbox] : /^https?:\/\//.test(original.target.description) ? [original.target.description] : [];
        if (!parts.length) { process.stdout.write(`The original ran a local server (${sanitizeText(original.target.description, 120)}). Give the command to start the same version: saktum reproduce ${origFile} -- <command>\n`); h.setExit(2); return; }
        const target: Target = parseTarget(parts);
        if (target.kind === "stdio" && o.env.length) target.env = Object.fromEntries(o.env.map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1)]; }));
        process.stdout.write(`Rerunning Saktum Check (${o.active ? "active, under the invitation" : "passive"}) against ${sanitizeText(parts.join(" "), 120)}...\n`);
        try { mine = signDocument(await runTrustCheck(target, { packs: packs(o.packs), mode: o.active ? "active" : "passive", pricePerMTokUsd: 3, callTools: inv?.callTools ?? [] }), key) as Result; }
        catch (e) { process.stdout.write(`Could not connect: ${sanitizeText((e as Error).message, 300)}\n`); h.setExit(2); return; }
        write(o.rerunOut, mine);
      }
      let rep;
      try { rep = buildReproduction(original, mine, key, { ...(inv ? { invitation: inv } : {}), ...(o.programme ? { programme: o.programme } : {}), ...(o.organisation ? { organisation: o.organisation } : {}) }); }
      catch (e) { process.stdout.write(`Could not build a reproduction: ${(e as Error).message}.\n`); h.setExit(2); return; }
      write(o.out, rep);
      const c = rep.comparison;
      const head = { reproduced: "\u2713 Reproduced", partly: "\u25cb Partly reproduced", "not-reproduced": "\u2717 Not reproduced", "not-comparable": "\u2013 Not comparable" }[rep.verdict];
      process.stdout.write(`${head}: ${c.agree} of ${c.compared} scored checks agree, ${c.disagree} differ, ${c.inconclusive} could not be compared.${rep.reason ? `\n  ${rep.reason}` : ""}\n`);
      for (const d of c.differences.slice(0, 10)) process.stdout.write(`  \u2260 ${sanitizeText(d.check, 60)}${d.subject ? ` (${sanitizeText(d.subject, 40)})` : ""}: publisher ${d.original}, you ${d.mine}\n`);
      process.stdout.write(`Grades: publisher ${original.grade ?? "-"}, your rerun ${mine.grade ?? "-"} (grades come from the checks; a reproduction never changes them).\nSigned reproduction: ${o.out}\n${SUBMIT(o.out)}\n`);
      h.setExit(rep.verdict === "reproduced" ? 0 : rep.verdict === "partly" ? 0 : 1);
    });

  // ------------------------------------------------------------ invitations and programmes
  const invite = program.command("invite").description("Testing invitations: the owner says who may test what, where and when (needed for active testing)");
  invite.command("create").requiredOption("--server <name>", "server name").requiredOption("--target <url-or-command>", "what testers connect to")
    .requiredOption("--until <date>", "last day of the window (YYYY-MM-DD)").option("--owner-name <name>", "your organisation", "the owner")
    .option("--fingerprint <tools>", "tools fingerprint of the version to test (from your signed result)").option("--sandbox <url>", "a sandbox endpoint for testers")
    .option("--active", "allow active checks (tool calls) in the sandbox", false).option("--call <tool>", "tools testers may call (repeatable)", collect, [] as string[])
    .option("--tester <did>", "invite only this tester (repeatable; default: open to anyone)", collect, [] as string[]).option("--term <text>", "an extra term (repeatable)", collect, [] as string[])
    .option("--key <path>").option("--out <file>", "", "saktum-invitation.json")
    .action((o: { server: string; target: string; until: string; ownerName: string; fingerprint?: string; sandbox?: string; active: boolean; call: string[]; tester: string[]; term: string[]; key?: string; out: string }) => {
      const inv = createInvitation({ ownerName: o.ownerName, server: o.server, description: o.target, ...(o.fingerprint ? { toolsFingerprint: o.fingerprint } : {}), ...(o.sandbox ? { sandbox: o.sandbox } : {}), active: o.active, callTools: o.call, until: o.until, testers: o.tester, terms: o.term }, loadOrCreateKey(o.key));
      write(o.out, inv);
      process.stdout.write(`Invitation ${inv.id} for ${sanitizeText(o.server, 80)}: ${o.active ? "active and passive" : "passive"} testing until ${o.until}, ${inv.testers === "open" ? "open to anyone" : `${inv.testers.length} named tester(s)`}. Signed: ${o.out}\nThe safe-harbour text is a TEMPLATE: review it with your lawyer before you share the invitation.\n`);
    });
  invite.command("verify").argument("<file>").option("--tester <did>", "check this tester may use it")
    .action((f: string, o: { tester?: string }) => { const r = checkInvitation(readJson<Invitation>(f), o.tester); process.stdout.write(r.ok ? "\u2713 Valid invitation, signed by its owner, inside its window.\n" : `\u2717 ${r.reason}\n`); h.setExit(r.ok ? 0 : 1); });

  const programme = program.command("programme").description("Sponsored testing: invite outside testing of your own tool; you pay rewards yourself, outside Saktum; it never changes the grade");
  programme.command("create").requiredOption("--invitation <file>").option("--reward <band=amount>", "reward band, e.g. critical=$1,500 (repeatable)", collect, [] as string[])
    .option("--key <path>").option("--out <file>", "", "saktum-programme.json")
    .action((o: { invitation: string; reward: string[]; key?: string; out: string }) => {
      const rewards = Object.fromEntries(o.reward.map((r) => { const i = r.indexOf("="); if (i < 1) throw new Error("--reward must look like critical=$1,500"); return [r.slice(0, i), r.slice(i + 1)]; }));
      const p = createProgramme({ invitation: readJson<Invitation>(o.invitation), rewards }, loadOrCreateKey(o.key)); write(o.out, p);
      process.stdout.write(`Programme ${p.id}: rewards ${Object.entries(rewards).map(([k, v]) => `${k} ${v}`).join(", ") || "(none listed)"}, paid by you outside Saktum; findings published after ${p.disclosureDays} days, fixed or not; never changes the grade. Signed: ${o.out}\n${SUBMIT(o.out)}\nPublic programmes: review the tester terms with your lawyer first.\n`);
    });

  // ------------------------------------------------------------ assurance and reputation
  program.command("assurance").description("A tool's trust on three axes: Grade (checks), Assurance (who else verified it, from the ledger) and Track record (receipts)")
    .argument("<result>", "the publisher's signed result").option("--ledger <file-or-url>", "ledger to read", DEFAULT_LEDGER_URL)
    .option("--accredited <did>", "a reviewer key you accept for L3 (repeatable)", collect, [] as string[]).option("--receipts <paths...>", "receipt logs from running it governed").option("--json", "print JSON", false)
    .action(async (f: string, o: { ledger: string; accredited: string[]; receipts?: string[]; json: boolean }) => {
      const r = readJson<Result>(f); const v = verifyDocument(r as never);
      if (!v.valid) { process.stdout.write(`The result's signature is not valid (${v.reason}).\n`); h.setExit(2); return; }
      const rs = receiptsSummary(o.receipts ?? []);
      const p = trustProfile(r, await entriesOf(o.ledger), { accredited: o.accredited, ...(rs ? { receipts: rs } : {}) });
      process.stdout.write(o.json ? JSON.stringify(p, null, 2) + "\n" : `${sanitizeText(String((r.target.serverInfo as { name?: string } | undefined)?.name ?? r.target.description), 100)}\n${trustProfileText(p)}\n`);
    });
  program.command("tester").description("A tester's public reputation, computed from the ledger (no token, no money)").command("profile").argument("[did]", "tester key (default: yours)")
    .option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL).option("--key <path>").option("--json", "", false)
    .action(async (did: string | undefined, o: { ledger: string; key?: string; json: boolean }) => {
      const r = testerReputation(await entriesOf(o.ledger), did ?? loadOrCreateKey(o.key).kid);
      process.stdout.write(o.json ? JSON.stringify(r, null, 2) + "\n" : `Tester ${r.tester}\n  ${r.level} (${r.points} points)\n  reproductions ${r.reproductions} (${r.confirmedReproductions} confirmed) \u00b7 findings ${r.findings} (${r.confirmedFindings} confirmed, ${r.rejectedFindings} rejected) \u00b7 panels ${r.panels} (${r.panelsWithMajority} with the majority)\n  Anyone recomputes this from the ledger: 10 per confirmed reproduction, severity points per confirmed finding, 5 per panel served.\n`);
    });

  // ------------------------------------------------------------ findings
  const finding = program.command("finding").description("Report a finding fairly: commit a signed digest first (first commit wins), reveal later; published after 90 days, fixed or not");
  finding.command("new").requiredOption("--title <text>").requiredOption("--severity <level>", "critical, high, medium or low").requiredOption("--description <text>")
    .option("--step <text>", "a step to reproduce it (repeatable)", collect, [] as string[]).option("--check <id>", "the Saktum check it relates to").option("--cvss <vector>").option("--out <file>", "", "saktum-finding.json")
    .action((o: { title: string; severity: string; description: string; step: string[]; check?: string; cvss?: string; out: string }) => {
      if (!["critical", "high", "medium", "low"].includes(o.severity)) throw new Error("--severity must be critical, high, medium or low");
      const f: FindingFile = { findingFormat: "0.1", title: o.title, severity: o.severity as FindingFile["severity"], description: o.description, steps: o.step, ...(o.check ? { check: o.check } : {}), ...(o.cvss ? { cvss: o.cvss } : {}), salt: randomBytes(16).toString("hex") };
      write(o.out, f); process.stdout.write(`Wrote ${o.out}. Keep it private: share it with the owner only. Next: saktum finding commit ${o.out} --server <name>\n`);
    });
  finding.command("commit").argument("<finding>").requiredOption("--server <name>").option("--fingerprint <tools>").option("--programme <id>").option("--invitation <file>")
    .option("--key <path>").option("--out <file>", "", "saktum-finding-commit.json")
    .action((f: string, o: { server: string; fingerprint?: string; programme?: string; invitation?: string; key?: string; out: string }) => {
      const c = commitFinding(readJson<FindingFile>(f), { server: o.server, ...(o.fingerprint ? { toolsFingerprint: o.fingerprint } : {}) }, loadOrCreateKey(o.key), { ...(o.programme ? { programme: o.programme } : {}), ...(o.invitation ? { invitation: sha256Tag(readFileSync(o.invitation)) } : {}) });
      write(o.out, c); process.stdout.write(`Finding ${c.id} committed (${c.severity}). Only its digest is public; send ${f} to the owner privately.\n${SUBMIT(o.out)}\nThe disclosure clock starts when it is recorded: published after 90 days, fixed or not.\n`);
    });
  finding.command("reveal").argument("<finding>").requiredOption("--commit <file>").option("--key <path>").option("--out <file>", "", "saktum-finding-reveal.json")
    .action((f: string, o: { commit: string; key?: string; out: string }) => { const r = revealFinding(readJson<FindingCommit>(o.commit), readJson<FindingFile>(f), loadOrCreateKey(o.key)); write(o.out, r); process.stdout.write(`Reveal for ${r.finding} matches its commitment. ${SUBMIT(o.out)}\n`); });
  finding.command("respond").description("As the owner: acknowledge, dispute, mark duplicate or fixed").requiredOption("--commit <file>").requiredOption("--decision <d>", "acknowledged, disputed, duplicate or fixed")
    .option("--fix-by <date>").option("--fixed-in <version>").option("--duplicate-of <id>").option("--severity <level>").option("--reason <text>").option("--key <path>").option("--out <file>", "", "saktum-finding-response.json")
    .action((o: { commit: string; decision: string; fixBy?: string; fixedIn?: string; duplicateOf?: string; severity?: string; reason?: string; key?: string; out: string }) => {
      if (!["acknowledged", "disputed", "duplicate", "fixed"].includes(o.decision)) throw new Error("--decision must be acknowledged, disputed, duplicate or fixed");
      const r = respondToFinding(readJson<FindingCommit>(o.commit), { decision: o.decision as "acknowledged", ...(o.fixBy ? { fixBy: o.fixBy } : {}), ...(o.fixedIn ? { fixedIn: o.fixedIn } : {}), ...(o.duplicateOf ? { duplicateOf: o.duplicateOf } : {}), ...(o.severity ? { severity: o.severity as "high" } : {}), ...(o.reason ? { reason: o.reason } : {}) }, loadOrCreateKey(o.key));
      write(o.out, r); process.stdout.write(`Response (${o.decision}) for ${r.finding} signed. Only the owner's response counts. ${SUBMIT(o.out)}\n`);
    });
  finding.command("status").argument("<id>").option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL)
    .action(async (id: string, o: { ledger: string }) => { const s = findingStatus(await entriesOf(o.ledger), id);
      process.stdout.write(`${s.finding}: ${s.status} (${s.severity}) \u00b7 reported ${s.reportedAt.slice(0, 10)} \u00b7 disclosure due ${s.disclosureDue.slice(0, 10)} \u00b7 ${s.published ? "published" : s.overdue ? "OVERDUE: publish it" : "private"}${s.panel ? ` \u00b7 panel ${s.panel}` : ""}\n`); });
  finding.command("due").description("Findings past their disclosure date and not yet published").option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL)
    .action(async (o: { ledger: string }) => { const d = findingsDue(await entriesOf(o.ledger)); process.stdout.write(d.length ? d.map((x) => `${x.finding} (${x.severity}, ${x.status}) due ${x.disclosureDue.slice(0, 10)}`).join("\n") + "\n" : "No findings are overdue.\n"); });
  finding.command("regression").description("Turn a confirmed finding's regression test into a provider test case").argument("<finding>").option("--tests <file>", "", "saktum.tests.yaml")
    .action((f: string, o: { tests: string }) => { const x = readJson<FindingFile>(f); if (!x.regressionTest) { process.stdout.write("This finding has no regressionTest; add one (a test case, see docs/TESTS.md) and run again.\n"); h.setExit(1); return; }
      const line = `# from finding "${x.title.replace(/[\r\n]/g, " ")}"\n- ${JSON.stringify(x.regressionTest)}\n`; writeFileSync(o.tests, (existsSync(o.tests) ? readFileSync(o.tests, "utf8").replace(/\n*$/, "\n") : "") + line); process.stdout.write(`Added a regression test to ${o.tests}; saktum test runs it from now on.\n`); });

  // ------------------------------------------------------------ panels
  const panel = program.command("panel").description("Dispute panels: reviewers drawn from reputable, independent testers; votes committed, then revealed; anyone recomputes the decision");
  panel.command("draw").requiredOption("--commit <file>").requiredOption("--owner <did>").option("--size <n>", "", "5").option("--min-points <n>", "", "10").option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL)
    .action(async (o: { commit: string; owner: string; size: string; minPoints: string; ledger: string }) => { const d = drawPanel(await entriesOf(o.ledger), readJson<FindingCommit>(o.commit), o.owner, { size: Number(o.size), minPoints: Number(o.minPoints) });
      process.stdout.write(`${d.eligible} eligible reviewers; drawn with seed ${d.seed}:\n${d.reviewers.map((r) => `  ${r}`).join("\n")}\nAnyone can redo this draw from the ledger. Next: saktum panel open --commit ${o.commit} --reviewer ... --seed ${d.seed}\n`); });
  panel.command("open").requiredOption("--commit <file>").option("--reviewer <did>", "(repeatable)", collect, [] as string[]).requiredOption("--seed <seed>").option("--question <text>").option("--key <path>").option("--out <file>", "", "saktum-panel.json")
    .action((o: { commit: string; reviewer: string[]; seed: string; question?: string; key?: string; out: string }) => { const p = openPanel(readJson<FindingCommit>(o.commit), o.reviewer, o.seed, loadOrCreateKey(o.key), { ...(o.question ? { question: o.question } : {}) });
      write(o.out, p); process.stdout.write(`Panel ${p.id}: ${p.reviewers.length} reviewers; votes by ${p.commitBy.slice(0, 10)}, reveals by ${p.revealBy.slice(0, 10)}. ${SUBMIT(o.out)}\n`); });
  panel.command("vote").requiredOption("--panel <file>").requiredOption("--vote <v>", "valid or invalid").requiredOption("--reason <text>").option("--severity <level>").option("--key <path>")
    .option("--out <file>", "your vote (submit now)", "saktum-vote.json").option("--reveal-out <file>", "your reveal (keep private until votes close)", "saktum-vote-reveal.json")
    .action((o: { panel: string; vote: string; reason: string; severity?: string; key?: string; out: string; revealOut: string }) => {
      if (!["valid", "invalid"].includes(o.vote)) throw new Error("--vote must be valid or invalid");
      const b = castVote(readJson<PanelOpen>(o.panel), { vote: o.vote as "valid", reason: o.reason, ...(o.severity ? { severity: o.severity as "high" } : {}), salt: randomBytes(16).toString("hex") }, loadOrCreateKey(o.key));
      write(o.out, b.vote); write(o.revealOut, b.reveal);
      process.stdout.write(`Vote committed: submit ${o.out} now (it hides your vote). After votes close, submit ${o.revealOut}; it only counts if it matches.\n`); });
  panel.command("tally").argument("<panel-id>").option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL)
    .action(async (id: string, o: { ledger: string }) => { const t = tallyPanel(await entriesOf(o.ledger), id);
      process.stdout.write(`Panel ${id}: ${t.tally.valid} valid, ${t.tally.invalid} invalid, ${t.tally.notRevealed} not revealed \u2192 ${t.decision}\n${t.problems.map((p) => `  \u26a0 ${p}`).join("\n")}${t.problems.length ? "\n" : ""}`); });
  panel.command("decide").argument("<panel-id>").option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL).option("--key <path>").option("--out <file>", "", "saktum-panel-decision.json")
    .action(async (id: string, o: { ledger: string; key?: string; out: string }) => { const d = decidePanel(await entriesOf(o.ledger), id, loadOrCreateKey(o.key)); write(o.out, d);
      process.stdout.write(`Decision for ${d.finding}: ${d.decision} (${d.tally.valid} valid, ${d.tally.invalid} invalid). Anyone recomputes it from the reveals. ${SUBMIT(o.out)}\n`); });

  // ------------------------------------------------------------ accredited reviews (L3)
  program.command("review").description("For accredited reviewers: record a review in the ledger (L3). Readers choose which reviewers they accept.").command("create")
    .requiredOption("--name <org>").requiredOption("--accreditation <text>").requiredOption("--server <name>").option("--fingerprint <tools>").requiredOption("--scope <text>")
    .requiredOption("--outcome <o>", "passed or failed").requiredOption("--valid-until <date>").option("--report <url>").option("--key <path>").option("--out <file>", "", "saktum-review.json")
    .action((o: { name: string; accreditation: string; server: string; fingerprint?: string; scope: string; outcome: string; validUntil: string; report?: string; key?: string; out: string }) => {
      const r = createReview({ name: o.name, accreditation: o.accreditation, subject: { server: o.server, ...(o.fingerprint ? { toolsFingerprint: o.fingerprint } : {}) }, scope: o.scope, outcome: o.outcome as "passed", validUntil: o.validUntil, ...(o.report ? { report: o.report } : {}) }, loadOrCreateKey(o.key));
      write(o.out, r); process.stdout.write(`Review signed by ${o.name}. ${SUBMIT(o.out)}\n`); });

  program.command("statement").description("Check any trust-network statement (reproduction, invitation, programme, finding, panel, review)").command("verify").argument("<file>")
    .action((f: string) => { const r = checkNetworkStatement(readJson(f)); process.stdout.write(r.ok ? `\u2713 Valid ${(readJson<{ type: string }>(f)).type}, signed by ${r.signer}\n` : `\u2717 ${r.reason}\n`); h.setExit(r.ok ? 0 : 1); });

  // ------------------------------------------------------------ trust between companies
  const receipts = program.commands.find((c) => c.name() === "receipts") ?? program.command("receipts");
  receipts.command("cosign").description("Co-sign the receipts in a log as the other company in the calls (both companies can then prove what happened)")
    .argument("<log>").option("--service <name>", "only receipts for calls to this service").option("--key <path>").option("--out <file>", "", "saktum-receipts-cosigned.jsonl")
    .action((f: string, o: { service?: string; key?: string; out: string }) => { const r = cosignLog(parseReceiptLog(readFileSync(f, "utf8")), loadOrCreateKey(o.key), { ...(o.service ? { service: o.service } : {}) });
      writeFileSync(o.out, r.entries.map((e) => JSON.stringify(e)).join("\n") + "\n"); process.stdout.write(`Co-signed ${r.cosigned} receipt(s) (${r.skipped} skipped). Your copy: ${o.out}\n`); });
  receipts.command("compare").description("Compare two companies' receipt logs call by call").argument("<mine>").argument("<theirs>")
    .action((a: string, b: string) => { const c = compareReceiptLogs(parseReceiptLog(readFileSync(a, "utf8")), parseReceiptLog(readFileSync(b, "utf8")));
      process.stdout.write(`${c.matched} calls match (${c.bothSigned} signed by both companies) \u00b7 ${c.differ.length} differ \u00b7 ${c.onlyMine.length} only in yours \u00b7 ${c.onlyTheirs.length} only in theirs \u00b7 signatures: yours ${c.mineVerified ? "valid" : "NOT valid"}, theirs ${c.theirsVerified ? "valid" : "NOT valid"}\n${c.differ.slice(0, 10).map((d) => `  \u2260 ${d.id}: ${d.fields.join(", ")}`).join("\n")}${c.differ.length ? "\n" : ""}`);
      h.setExit(c.differ.length || c.onlyMine.length || c.onlyTheirs.length ? 1 : 0); });
  const usage = program.commands.find((c) => c.name() === "usage");
  (usage ?? program).command("check").description("Check a provider's usage statement against your own receipts").argument("<statement>").requiredOption("--receipts <log>").option("--agreement <file>")
    .action((f: string, o: { receipts: string; agreement?: string }) => { const r = checkUsageStatement(readJson(f), parseReceiptLog(readFileSync(o.receipts, "utf8")), o.agreement ? readJson<Agreement>(o.agreement) : undefined);
      process.stdout.write(r.ok ? `\u2713 The statement matches your receipts: ${r.totalUnits} credits, signed by ${r.signedBy}.\n` : `\u2717 ${r.problems.join("\n\u2717 ")}\n`); h.setExit(r.ok ? 0 : 1); });

  program.command("dispute").description("A dispute pack: the agreement, both companies' receipts compared, and the usage statement checked, in one signed folder").command("pack")
    .requiredOption("--claim <text>").requiredOption("--raised-by <org>").requiredOption("--mine <log>").option("--theirs <log>").option("--agreement <file>").option("--statement <file>")
    .option("--key <path>").option("--out <dir>", "", "saktum-dispute-pack")
    .action((o: { claim: string; raisedBy: string; mine: string; theirs?: string; agreement?: string; statement?: string; key?: string; out: string }) => {
      const key = loadOrCreateKey(o.key);
      const s = disputeSummary({ claim: o.claim, raisedBy: o.raisedBy, mine: parseReceiptLog(readFileSync(o.mine, "utf8")), ...(o.theirs ? { theirs: parseReceiptLog(readFileSync(o.theirs, "utf8")) } : {}), ...(o.agreement ? { agreement: readJson<Agreement>(o.agreement) } : {}), ...(o.statement ? { statement: readJson(o.statement) } : {}) });
      const signed = signDocument(s, key);
      const esc = (x: string) => x.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
      const html = `<!doctype html><meta charset="utf-8"><title>Dispute: ${esc(s.claim)}</title><style>body{font:15px/1.6 system-ui;max-width:820px;margin:30px auto;padding:0 18px}li{margin:6px 0}</style><h1>What the evidence says</h1><p><b>Claim:</b> ${esc(s.claim)}<br><b>Raised by:</b> ${esc(s.raisedBy)}</p><ul>${s.findings.map((f) => `<li>${esc(f)}</li>`).join("")}</ul><p>Every point is recomputed from the signed files in this folder. Check the folder: <code>saktum verify-pack ${esc(basename(o.out))}</code></p>\n`;
      const files: Record<string, string | Buffer> = { "dispute.json": JSON.stringify(signed, null, 2) + "\n", "index.html": html, [`evidence/${basename(o.mine)}`]: readFileSync(o.mine) };
      for (const p of [o.theirs, o.agreement, o.statement].filter(Boolean) as string[]) files[`evidence/${basename(p)}`] = readFileSync(p);
      writePack(o.out, "dispute-pack.json", s.claim, files, key);
      process.stdout.write(`${s.findings.map((f) => `\u2022 ${f}`).join("\n")}\nDispute pack: ${o.out}/ (check it with: saktum verify-pack ${o.out})\n`);
    });

  program.command("trust-centre").description("A trust centre page for your company: each tool's Grade, Assurance and Track record, agreements, findings and programmes, from signed evidence")
    .requiredOption("--org <name>").requiredOption("--result <file>", "a signed result for one of your tools (repeatable)", collect, [] as string[])
    .option("--ledger <file-or-url>", "", DEFAULT_LEDGER_URL).option("--agreement <file>", "an agreement in force (repeatable; rates are not shown)", collect, [] as string[])
    .option("--receipts <paths...>", "receipt logs (adds the track record)").option("--accredited <did>", "reviewer keys you accept for L3 (repeatable)", collect, [] as string[])
    .option("--key <path>").option("--out <dir>", "", "saktum-trust-centre")
    .action(async (o: { org: string; result: string[]; ledger: string; agreement: string[]; receipts?: string[]; accredited: string[]; key?: string; out: string }) => {
      const key = loadOrCreateKey(o.key); const results = o.result.map((f) => readJson<Result>(f));
      const bad = results.filter((r) => !verifyDocument(r as never).valid); if (bad.length) { process.stdout.write(`${bad.length} result(s) have invalid signatures; a trust centre is built only from unaltered signed results.\n`); h.setExit(2); return; }
      const rs = receiptsSummary(o.receipts ?? []);
      const t = trustCentreData({ organisation: o.org, results, entries: await entriesOf(o.ledger), agreements: o.agreement.map((f) => readJson<Agreement>(f)), me: [key.kid, ...results.map((r) => r.signature!.kid)], accredited: o.accredited, ...(rs ? { receipts: rs } : {}) });
      const files: Record<string, string | Buffer> = { "index.html": trustCentreHtml(t), "trust-centre.json": JSON.stringify(signDocument(t, key), null, 2) + "\n" };
      for (const f of o.result) files[`evidence/${basename(f)}`] = readFileSync(f);
      writePack(o.out, "trust-centre-pack.json", o.org, files, key);
      process.stdout.write(`Trust centre for ${sanitizeText(o.org, 80)}: ${t.servers.map((s) => `${s.name} ${s.profile.grade.grade ?? "-"} \u00b7 ${s.profile.assurance.level}`).join("; ")}; ${t.agreements.length} agreement(s); ${t.findings.length} finding(s). Open ${o.out}/index.html; publish the folder anywhere.\n`);
    });
}
