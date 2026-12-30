// v0.28 commands (final scope 29 Dec 2026): easy to adopt, and able to show who uses it and who would pay.
// start, publish, rules suggest, approvals report, report --week, agents inventory, supplier-pack, import sarif,
// packs new / digest, status --share, feedback. Nothing is sent anywhere: links are printed for the person to open.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { platform, release } from "node:os";
import type { Command } from "commander";
import { loadOrCreateKey, verifyDocument, signDocument } from "@saktum/sign";
import {
  sanitizeText, parseReceiptLog, verifyReceiptLog, parseRepoRules, ENGINE_VERSION,
  suggestRules, approvalsReport, approvalEventsFromReceipts, approvalEventsFromFile, valueReport, valueReportHtml, buildInventory, inventoryCsv,
  importSarif, verifyImport, buildAttestation, withValidity, attestationBadgeSvg, compareImports, checkIn, checkInUrl, feedbackUrl, publishUrl, badgeMarkdown, starterPack, packDigest,
  defaultsFromDeclarations, declaredServerFrom, DEFAULT_APPROVALS, trustCentreData, trustCentreHtml, trustProfile, parseLedger,
  type ReceiptLogEntry, type ScannerImport, type Result
} from "@saktum/testkit-core";

const readJson = <T>(f: string): T => { try { return JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, "")) as T; } catch (e) { throw new Error(`Could not read ${f}: ${(e as Error).message}`); } };
const write = (f: string, x: unknown) => writeFileSync(f, JSON.stringify(x, null, 2) + "\n");
const collect = (v: string, acc: string[]) => [...acc, v];
const RULES = ".saktum/agents.yml";

/** Every receipt log under the given files or folders (default: this repository's receipts folder), each chain verified. */
export function loadReceipts(paths: string[], dir = "."): { entries: ReceiptLogEntry[]; verified: boolean; files: number } {
  let list = paths;
  if (!list.length) {
    const rf = join(dir, RULES);
    const r = existsSync(rf) ? (() => { try { return parseRepoRules(readFileSync(rf, "utf8")); } catch { return undefined; } })() : undefined;
    list = [join(dir, r?.receipts ?? ".saktum/receipts/")];
  }
  const files = list.flatMap((p) => !existsSync(p) ? [] : statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".jsonl")).map((f) => join(p, f)) : [p]);
  let verified = files.length > 0; const entries: ReceiptLogEntry[] = [];
  for (const f of files) { const e = parseReceiptLog(readFileSync(f, "utf8")); if (!verifyReceiptLog(e).ok) verified = false; entries.push(...e); }
  entries.sort((a, b) => a.receipt.issuedAt.localeCompare(b.receipt.issuedAt));
  return { entries, verified, files: files.length };
}
const sinceDays = (entries: ReceiptLogEntry[], days: number) => { const cut = new Date(Date.now() - days * 86400000).toISOString(); return entries.filter((e) => e.receipt.issuedAt >= cut); };

/** Which side is this: a tool provider (an MCP server in this folder) or a team running agents? */
export function detectSide(dir: string): { side: "provider" | "caller"; why: string } {
  const pkg = join(dir, "package.json");
  if (existsSync(pkg)) { try { const p = readJson<{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(pkg); const deps = { ...p.dependencies, ...p.devDependencies };
    if (Object.keys(deps).some((d) => d === "@modelcontextprotocol/sdk" || d === "fastmcp" || d === "mcp-framework")) return { side: "provider", why: "package.json depends on an MCP server SDK" }; } catch { /* ignore */ } }
  for (const f of ["pyproject.toml", "requirements.txt"]) if (existsSync(join(dir, f)) && /\b(mcp|fastmcp)\b/i.test(readFileSync(join(dir, f), "utf8"))) return { side: "provider", why: `${f} uses an MCP server library` };
  if (existsSync(join(dir, "go.mod")) && /modelcontextprotocol|mcp-go/i.test(readFileSync(join(dir, "go.mod"), "utf8"))) return { side: "provider", why: "go.mod uses an MCP server library" };
  return { side: "caller", why: "no MCP server code here, so this looks like a place where agents run" };
}

export function registerV028(program: Command, h: { setExit: (n: number) => void }) {
  // ------------------------------------------------------------ 11. start
  program.command("start")
    .description("The shortest path for your side: tool providers (check, declare, publish) or teams running agents (replay, exposure, rules in observe mode)")
    .option("--dir <folder>", "the folder to look at", ".")
    .option("--side <side>", "provider or caller (default: worked out from the folder)")
    .action((o: { dir: string; side?: string }) => {
      const d = o.side === "provider" || o.side === "caller" ? { side: o.side as "provider" | "caller", why: "you chose it" } : detectSide(o.dir);
      const rulesThere = existsSync(join(o.dir, RULES));
      const lines = d.side === "provider" ? [
        `You build tools (${d.why}). Three steps, about 30 minutes in all:`, "",
        "  1. Check your server (2 min): a grade and a fix for each finding. Nothing is uploaded.",
        "       npx saktum check --key publisher.json --out result.json -- <command that starts your server>",
        "  2. Say what each tool does (15 min): reads, writes, can't be undone, moves money. Teams using your tools get",
        "     approvals only where you declare them.",
        "       npx saktum bindings -- <server>        then add io.saktum/action (or MCP annotations) to each tool",
        "       npx saktum manifest create --publisher \"<you>\" -- <server>",
        "  3. Publish your passport (10 min): prove you own it, then send the prefilled submission yourself.",
        "       npx saktum publish result.json --ownership repo:<owner>/<repo>",
        "", "Then: invite others to rerun your checks (saktum invite create), and add the GitHub Action to re-check every release."
      ] : [
        `You run agents (${d.why}). Three steps, about 10 minutes in all:`, "",
        "  1. See what your agent already did (1 min), from Claude Code and Codex history, read locally:",
        "       npx saktum replay",
        "  2. See what your agents can reach (2 min): every MCP server and tool they are set up to use:",
        "       npx saktum exposure",
        `  3. One set of rules, watching first (5 min)${rulesThere ? ": you already have .saktum/agents.yml (saktum rules status)" : ""}:`,
        "       npx saktum rules init --observe        records what would be stopped, blocks nothing",
        "     A week later: npx saktum rules suggest   enforce the few rules the evidence supports.",
        "", "Then: npx saktum report --week makes a one-page summary to share. Tell us how it went: npx saktum feedback"
      ];
      process.stdout.write(lines.join("\n") + "\n\nOptional: npx saktum status --share prints a counts-only check-in you can send, so the public numbers show people using Saktum.\n");
    });

  // ------------------------------------------------------------ 12. publish
  program.command("publish")
    .description("Publish your server's passport in one step: verify your signed check result, make the attestation, say how you prove ownership, and print the prefilled submission (you send it) and a README badge")
    .argument("<result>", "a signed check result (saktum check --key <key> --out result.json -- <server>)")
    .requiredOption("--ownership <proof>", "how you prove ownership: domain:<example.com> (after saktum org verify-domain), repo:<owner>/<repo> (a .well-known/saktum.json naming your key), or key")
    .option("--manifest <file>", "a signed manifest with your tools' declarations (saktum manifest create): checked, and to be served next to your server")
    .option("--out <file>", "the attestation", "saktum-attestation.json")
    .option("--badge <file>", "a README badge (SVG)", "saktum-badge.svg")
    .option("--valid-days <n>", "how long the attestation is valid (re-publish on every release; the GitHub Action can)", "90")
    .option("--key <path>", "signing key file")
    .action((file: string, o: { ownership: string; manifest?: string; out: string; badge: string; validDays: string; key?: string }) => {
      const result = readJson<Result>(file);
      const v = verifyDocument(result as never);
      if (!v.valid) { process.stdout.write("The check result is not signed, or its signature does not verify. Run: saktum check --key <key> --out result.json -- <server>\n"); h.setExit(1); return; }
      if (!/^(domain:[a-z0-9.-]+\.[a-z]{2,}|repo:[\w.-]+\/[\w.-]+|key)$/i.test(o.ownership)) throw new Error("--ownership must be domain:<example.com>, repo:<owner>/<repo> or key.");
      if (o.manifest && !verifyDocument(readJson(o.manifest) as never).valid) { process.stdout.write("The manifest's signature does not verify.\n"); h.setExit(1); return; }
      const att = signDocument(withValidity(buildAttestation(result), Number(o.validDays) || 90), loadOrCreateKey(o.key)) as ReturnType<typeof buildAttestation> & { validUntil: string };
      write(o.out, att); writeFileSync(o.badge, attestationBadgeSvg(att as never));
      const server = String(att.subject.server); const grade = String(att.claims.trustGrade ?? "ungraded");
      const how = o.ownership.startsWith("repo:") ? `add .well-known/saktum.json to ${o.ownership.slice(5)} containing {"kid": "${v.kid}"}, so anyone can check that the key is yours`
        : o.ownership.startsWith("domain:") ? `serve https://${o.ownership.slice(7)}/.well-known/saktum.json (saktum org verify-domain shows the content), so anyone can check it` : "by key only: the passport names this key as the publisher, nothing more";
      const url = publishUrl({ server, attestation: att, ownership: o.ownership });
      process.stdout.write(`Verified ${sanitizeText(server, 80)}: trust grade ${grade}, signed by ${sanitizeText(v.kid ?? "", 60)}.\n` +
        `Wrote ${sanitizeText(o.out)} (valid until ${att.validUntil.slice(0, 10)}) and ${sanitizeText(o.badge)}.\nOwnership: ${how}.${o.manifest ? ` Serve ${sanitizeText(o.manifest)} next to your server so callers get your declarations.` : " Add your tools' declarations (saktum manifest create) so callers get sensible rules."}\n\n` +
        `Open this link to submit it to the public index (review it first; Saktum never posts for you):\n${url}\n\nREADME badge:\n${badgeMarkdown(server, grade)}\n`);
    });

  // ------------------------------------------------------------ 6. rules suggest
  const rules = program.commands.find((c) => c.name() === "rules") ?? program.command("rules");
  rules.command("suggest")
    .description("Suggest rules from what agents actually did (best after a week in observe mode): what to enforce, what asks too often, what nobody needed")
    .option("--receipts <path>", "a receipt log or folder (repeatable; default: this repository's receipts)", collect, [])
    .option("--dir <folder>", "the repository", ".")
    .option("--days <n>", "how far back", "30")
    .option("--json", "JSON", false)
    .action((o: { receipts: string[]; dir: string; days: string; json: boolean }) => {
      const { entries } = loadReceipts(o.receipts, o.dir);
      const rf = join(o.dir, RULES); const r = existsSync(rf) ? parseRepoRules(readFileSync(rf, "utf8")) : undefined;
      const s = suggestRules(sinceDays(entries, Number(o.days) || 30), { commandsDeny: r?.commands.deny, commandsAsk: r?.commands.ask, toolsDeny: r?.tools.deny, toolsAsk: r?.tools.ask });
      if (o.json) { process.stdout.write(JSON.stringify(s, null, 2) + "\n"); return; }
      const label: Record<string, string> = { enforce: "Enforce", review: "Review first", "record-only": "Record, don't ask", "keep-asking": "Keep asking", "deny-unused": "Deny (unused)" };
      process.stdout.write(`${s.summary}\n${s.suggestions.length ? s.suggestions.map((x) => `  ${label[x.change]!.padEnd(18)} ${sanitizeText(x.rule, 60)}: ${x.evidence}`).join("\n") : "  No suggestions yet: run with rules in observe mode for a week, then try again."}\n` +
        (s.suggestions.some((x) => x.change === "enforce") && r?.mode === "observe" ? "\nWhen ready: set mode: enforce in .saktum/agents.yml.\n" : ""));
    });

  // ------------------------------------------------------------ 5. approvals report
  const approvals = program.commands.find((c) => c.name() === "approvals") ?? program.command("approvals");
  approvals.command("report")
    .description("Is oversight real? Approval rate, time to decide, who approves, and signs of rubber-stamping (for review packs and auditors)")
    .option("--receipts <path>", "receipt logs or folders (repeatable; default: this repository's receipts)", collect, [])
    .option("--approvals <file>", "the approvals file (signed approvals of exactly one action)")
    .option("--dir <folder>", "the repository", ".")
    .option("--days <n>", "how far back", "30")
    .option("--json", "JSON", false)
    .action((o: { receipts: string[]; approvals?: string; dir: string; days: string; json: boolean }) => {
      const { entries } = loadReceipts(o.receipts, o.dir);
      const af = o.approvals ?? DEFAULT_APPROVALS();
      const events = [...approvalEventsFromReceipts(sinceDays(entries, Number(o.days) || 30)), ...(existsSync(af) ? approvalEventsFromFile(readJson(af)) : [])];
      const r = approvalsReport(events);
      process.stdout.write(o.json ? JSON.stringify(r, null, 2) + "\n" : `${r.summary}\n${r.repeated.length ? `Approved again and again (candidates for a rule): ${r.repeated.map((x) => `${sanitizeText(x.tool, 50)} x${x.times}`).join(", ")}\n` : ""}`);
    });

  // ------------------------------------------------------------ 17. report --week
  program.command("report")
    .description("A one-page summary to forward: what agents did, what was stopped or held for a person, tools checked, and whether oversight is real (counts only, made on this machine)")
    .option("--week", "the last 7 days (default)", true)
    .option("--days <n>", "another period, in days")
    .option("--receipts <path>", "receipt logs or folders (repeatable)", collect, [])
    .option("--checks <file>", "check results to list (repeatable)", collect, [])
    .option("--dir <folder>", "the repository", ".")
    .option("--html <file>", "the one-page report", "saktum-week.html")
    .option("--json", "JSON", false)
    .action((o: { days?: string; receipts: string[]; checks: string[]; dir: string; html: string; json: boolean }) => {
      const { entries, verified } = loadReceipts(o.receipts, o.dir);
      const win = sinceDays(entries, Number(o.days ?? 7) || 7);
      const checks = o.checks.map((f) => { const r = readJson<Result>(f); return { server: String((r.target?.serverInfo as { name?: string } | undefined)?.name ?? r.target?.description ?? basename(f)), ...(r.grade ? { grade: r.grade } : {}), ...(r.scores?.overall !== null && r.scores?.overall !== undefined ? { score: r.scores.overall } : {}) }; });
      const rep = valueReport(win, { checks, oversight: approvalsReport(approvalEventsFromReceipts(win)), verified });
      if (o.json) { process.stdout.write(JSON.stringify(rep, null, 2) + "\n"); return; }
      writeFileSync(o.html, valueReportHtml(rep));
      process.stdout.write(`${rep.headline}\nWrote ${sanitizeText(o.html)} (one page, counts only).\n\nTo share:\n${rep.shareText}\n`);
    });

  // ------------------------------------------------------------ 1. agents inventory
  const agents = program.commands.find((c) => c.name() === "agents") ?? program.command("agents");
  agents.command("inventory")
    .description("A model inventory for risk tools: one row per agent client and per tool server it can reach (owner, purpose, risk tier, reach, supplier, independent review, monitoring)")
    .option("--format <f>", "csv or json", "csv")
    .option("--out <file>", "write to a file (default: print)")
    .option("--owner <name>", "accountable owner to fill in every row")
    .option("--exposure <file>", "an exposure report (saktum exposure --out); default: read this machine")
    .option("--receipts <path>", "receipts showing since when each service is monitored (repeatable)", collect, [])
    .option("--ledger <file>", "a trust ledger, for each server's assurance level")
    .option("--declarations <file>", "providers' declarations (tools/list results or signed manifests; repeatable)", collect, [])
    .action(async (o: { format: string; out?: string; owner?: string; exposure?: string; receipts: string[]; ledger?: string; declarations: string[] }) => {
      const x = o.exposure ? readJson<Parameters<typeof buildInventory>[0]>(o.exposure) : (await import("./v023cmd.js")).machineExposure();
      const monitored: Record<string, string> = {};
      for (const e of loadReceipts(o.receipts).entries) { const s = e.receipt.envelope.target.service; if (!monitored[s]) monitored[s] = e.receipt.issuedAt.slice(0, 10); }
      const assurance: Record<string, { level: string; at?: string }> = {};
      if (o.ledger) { const entries = parseLedger(readFileSync(o.ledger, "utf8")); for (const s of x.servers) { try { const p = trustProfile({ scores: { overall: null }, target: { description: s.name } }, entries); if (p.assurance.level !== "L0") assurance[s.name] = { level: `${p.assurance.level} ${p.assurance.label}`, ...(p.assurance.lastVerified ? { at: p.assurance.lastVerified.slice(0, 10) } : {}) }; } catch { /* not in the ledger */ } } }
      const declared: Record<string, number> = {}; for (const f of o.declarations) { const d = declaredServerFrom(readJson(f), f); declared[d.server] = d.tools.length; }
      const inv = buildInventory(x, { ...(o.owner ? { owner: o.owner } : {}), assurance, monitored, declared });
      const text = o.format === "json" ? JSON.stringify(inv, null, 2) + "\n" : inventoryCsv(inv);
      if (o.out) { writeFileSync(o.out, text); process.stdout.write(`Wrote ${inv.rows.length} row(s) to ${sanitizeText(o.out)}. Fill in owner and purpose, then import it into your risk tool.\n`); } else process.stdout.write(text);
    });

  // ------------------------------------------------------------ 2. supplier-pack
  program.command("supplier-pack")
    .description("For companies selling agents or tools to banks: one signed bundle for a supplier review (grade, who reproduced it, findings history, trust page, questionnaire, index by third-party-risk headings)")
    .requiredOption("--company <name>", "your company")
    .option("--result <file>", "signed check results (repeatable)", collect, [])
    .option("--ledger <file>", "the trust ledger (reproductions, findings, reviews)")
    .option("--questionnaire <file>", "your security questionnaire answers (Markdown)")
    .option("--out <dir>", "folder for the pack", "supplier-pack")
    .option("--key <path>", "signing key")
    .action(async (o: { company: string; result: string[]; ledger?: string; questionnaire?: string; out: string; key?: string }) => {
      const { writePack } = await import("./v027cmd.js");
      const key = loadOrCreateKey(o.key);
      const results = o.result.map((f) => readJson<Result>(f));
      const entries = o.ledger ? parseLedger(readFileSync(o.ledger, "utf8")) : [];
      const servers = results.map((r) => String((r.target?.serverInfo as { name?: string } | undefined)?.name ?? r.target?.description ?? "server"));
      const profiles = results.map((r) => { try { return trustProfile(r as never, entries); } catch { return undefined; } });
      const files: Record<string, string> = {};
      results.forEach((r, i) => { files[`results/${i + 1}-${servers[i]!.replace(/[^\w.-]/g, "_")}.json`] = JSON.stringify(r, null, 2) + "\n"; });
      try { const data = trustCentreData({ organisation: o.company, results: results as never, entries }); files["trust-centre/index.html"] = trustCentreHtml(data as never); } catch { /* optional */ }
      if (o.questionnaire) files["QUESTIONNAIRE.md"] = readFileSync(o.questionnaire, "utf8");
      const row = (q: string, a: string) => `| ${q} | ${a} |`;
      files["INDEX.md"] = [`# Supplier evidence pack: ${o.company}`, "", `Made ${new Date().toISOString().slice(0, 10)} with saktum ${ENGINE_VERSION}. Every file is listed with its SHA-256 in supplier-pack.json, signed. Verify: \`npx saktum verify-pack ${o.out}\`.`, "",
        "Organised under the headings of a third-party-risk review (for example OSFI Guideline B-10). Evidence for, not a compliance claim.", "",
        "| Review question | Where the evidence is |", "| --- | --- |",
        row("Who is the supplier, and what do the tools do?", "results/ (target, declared capabilities), trust-centre/"),
        row("How was the product tested, and by whom?", `results/ (grade, every check and its result); ${profiles.some((p) => p && p.assurance.level >= "L2") ? "independent reproductions in the next row" : "no independent reproductions yet"}`),
        row("Has anyone independent checked it?", profiles.map((p, i) => `${servers[i]}: ${p ? `${p.assurance.level} ${p.assurance.label}` : "L1 (self-tested)"}`).join("; ") || "none yet"),
        row("What problems were found, and were they fixed?", profiles.map((p, i) => p && p.findings.reported ? `${servers[i]}: ${p.findings.reported} reported, ${p.findings.fixed} fixed, ${p.findings.open} open` : "").filter(Boolean).join("; ") || "no findings recorded in the ledger"),
        row("How is risk managed in operation?", "trust-centre/ (rules, receipts, oversight); QUESTIONNAIRE.md"),
        row("What happens if the supplier stops?", "Every result and receipt verifies offline with published formats; Saktum is Apache-2.0."),
        row("Security questionnaire", o.questionnaire ? "QUESTIONNAIRE.md" : "not included (pass --questionnaire)"), ""].join("\n");
      writePack(o.out, "supplier-pack.json", o.company, files, key);
      process.stdout.write(`Wrote ${sanitizeText(o.out)}/ (${Object.keys(files).length} files and a signed supplier-pack.json). A bank can verify it with: npx saktum verify-pack ${sanitizeText(o.out)}\n`);
    });

  // ------------------------------------------------------------ 3. import sarif
  const imp = program.command("import").description("Other scanners' results as signed, labelled evidence (never part of the grade)");
  imp.command("sarif").description("Import a SARIF file from any scanner as signed evidence about a server")
    .argument("<file>", "the SARIF file").requiredOption("--server <name>", "the server it is about")
    .option("--fingerprint <sha256>", "the server's tool fingerprint (from a check result)")
    .option("--out <file>", "where to write the signed import", "scanner-import.json")
    .option("--compare <file>", "another signed import of the same scanner and server: do the runs agree?")
    .option("--key <path>", "signing key")
    .action((file: string, o: { server: string; fingerprint?: string; out: string; compare?: string; key?: string }) => {
      const x = importSarif(readJson(file), { server: o.server, ...(o.fingerprint ? { toolsFingerprint: o.fingerprint } : {}) }, loadOrCreateKey(o.key));
      write(o.out, x);
      process.stdout.write(`Imported ${x.findings.length} finding(s) from ${sanitizeText(x.scanner.name, 60)}${x.scanner.version ? ` ${sanitizeText(x.scanner.version, 20)}` : ""} as signed evidence: ${sanitizeText(o.out)}. It is labelled as imported and never changes the grade.\n`);
      if (o.compare) { const other = readJson<ScannerImport>(o.compare); if (!verifyImport(other).valid) throw new Error(`${o.compare} is not a valid signed import.`);
        const c = compareImports(other, x); process.stdout.write(`${c.verdict === "reproduced" ? "Reproduced" : "Differs"}: ${c.same} finding(s) in both, ${c.onlyFirst.length} only in the first run, ${c.onlySecond.length} only in this one.\n`); if (c.verdict !== "reproduced") h.setExit(1); }
    });
  imp.command("verify").argument("<file>").description("Check a signed scanner import").action((file: string) => {
    const x = readJson<ScannerImport>(file); const v = verifyImport(x);
    process.stdout.write(v.valid ? `Valid: ${x.findings.length} finding(s) from ${sanitizeText(x.scanner.name, 60)} about ${sanitizeText(x.target.server, 60)}, imported by ${sanitizeText(v.kid ?? "", 40)}.\n` : "Not valid: the signature does not verify, or it claims to affect the grade.\n");
    if (!v.valid) h.setExit(1);
  });

  // ------------------------------------------------------------ 4. packs new / digest
  const packs = program.commands.find((c) => c.name() === "packs") ?? program.command("packs").description("Check packs: write your own, and pin them by digest");
  packs.command("new").description("Start your own check pack (a bank's policy, a firm's validation steps): a pack with one check and how to test it")
    .argument("<name>", "a short name, for example acme-policy").option("--title <text>", "what the pack is for", "Our own checks").option("--dir <folder>", "where to create it", ".")
    .action((name: string, o: { title: string; dir: string }) => {
      const p = starterPack(name, o.title); const folder = join(o.dir, name.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
      if (existsSync(folder)) throw new Error(`${folder} already exists.`);
      mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "pack.yaml"), p.yaml); writeFileSync(join(folder, "README.md"), p.test);
      process.stdout.write(`Created ${sanitizeText(folder)}/pack.yaml and README.md. Try it: npx saktum check --packs ${sanitizeText(folder)} -- <server>\n`);
    });
  packs.command("digest").description("The digest of a pack folder, so reruns can prove they used the same checks").argument("<folder>")
    .action((folder: string) => {
      const files = readdirSync(folder).filter((f) => /\.(ya?ml|json)$/.test(f)).map((f) => ({ name: f, text: readFileSync(join(folder, f), "utf8") }));
      if (!files.length) throw new Error(`${folder} has no pack files.`);
      process.stdout.write(`${packDigest(files)}  ${sanitizeText(folder)} (${files.length} file(s))\n`);
    });

  // ------------------------------------------------------------ 15. status --share
  const status = program.commands.find((c) => c.name() === "status") ?? program.command("status").description("How Saktum is running here");
  status.option("--share", "print a counts-only check-in you can send to the public numbers (nothing is sent)", false).option("--dir <folder>", "the folder", ".")
    .action((o: { share: boolean; dir: string }) => {
      const side = detectSide(o.dir).side;
      const rf = join(o.dir, RULES); const r = existsSync(rf) ? (() => { try { return parseRepoRules(readFileSync(rf, "utf8")); } catch { return undefined; } })() : undefined;
      const { entries } = loadReceipts([], o.dir);
      const week = sinceDays(entries, 7).length;
      const days = new Set(entries.map((e) => e.receipt.issuedAt.slice(0, 10))).size;
      const step = side === "caller" ? (r ? 3 : entries.length ? 2 : 1) : existsSync(join(o.dir, "result.json")) ? 1 : 0;
      process.stdout.write(`Side: ${side}. Rules: ${r ? r.mode : "none"}. Receipts: ${entries.length} (${week} this week) over ${days} day(s).\n`);
      if (o.share) { const c = checkIn({ version: ENGINE_VERSION, side, step, daysActive: days, receiptsThisWeek: week, rulesMode: r ? r.mode : "none" });
        process.stdout.write(`\nThis is everything the check-in contains:\n${JSON.stringify(c, null, 1)}\n\nTo send it, open (you review and submit; nothing is sent otherwise):\n${checkInUrl(c)}\n`); }
    });

  // ------------------------------------------------------------ 16. feedback
  program.command("feedback").description("Tell us what worked and what didn't, or why you stopped: prints a prefilled issue link (you send it)")
    .option("--stopped <reason>", "you stopped using Saktum (or switched rules off): one line on why").argument("[text...]", "your feedback")
    .action((text: string[], o: { stopped?: string }) => {
      const url = feedbackUrl({ version: ENGINE_VERSION, os: `${platform()} ${release()}`, ...(o.stopped ? { stopped: o.stopped } : {}), text: text.join(" ") });
      process.stdout.write(`Thank you. Open this link to send it (review it first; nothing is sent otherwise):\n${url}\n`);
    });

  return { resolveDeclarations: (files: string[]) => defaultsFromDeclarations(files.map((f) => declaredServerFrom(readJson(f), resolve(f)))) };
}
