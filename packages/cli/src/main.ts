#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { renderReceiptsView, passportSlug, renderAgentPassport, renderAssessment, renderLedgerPassport, renderPassportGallery, renderServerPassport, badgeSvg, checksTable, renderHtml, renderPacket, renderTerminal, SELF_SIGNED_NOTE, toSarif } from "@saktum/report";
import { loadOrCreateKey, sha256Tag, signDocument, verifyDocument } from "@saktum/sign";
import { withValidity, attestationBadgeSvg, actionClass, bindingsFor, describeMandate, attestationToCredential, receiptsToOtlp, roiEstimate, ROI_DEFAULTS, signCredentialJwt, verifyCredentialJwt, watchAllowlist, type WatchEntry, approvalsRequired, verifyOidcToken, simulatePolicy, learnTools, parseCedar, memorySnapshot, memoryDrift, importDecisions, verifyReceiptsWithTrust, verifyDocWithTrust, countersignLog, verifyCountersigns, traceRecord, lookalikeOf, OUTCOME_EXIT, OUTCOME_MEANING, type Trust, draftTools, renderDraft, reinstateMandate, gateAgent, signPolicy, verifyPolicy, appendStatement, makeCheckpoint, signRevocation, validWitnesses, verifyAgainstCheckpoint, verifyDomain, verifyPasskeyAssertion, verifyPasskeyRegistration, verifyWallet, witnessCheckpoint, type Checkpoint, listPending, scanAgents, crosswalk, coverageSummary, DISCLAIMER, agentMaturity, acceptAgreement, buildManifest, draftAgreement, findOrphans, issueCredential, kpis, organisationRoot, searchCatalogue, topUp, usageStatement, verifyAgreement, verifyChain, walletBalance, type Agreement, type Credential, type Manifest, approveAction, checkOperator, cosignMandate, revocationOf, revokeMandate, trustStatement, agentRiskTier, checkMandate, createMandate, parseReceiptLog, summariseReceipts, verifyReceiptLog, type Mandate, allowlistFromLedger, appendToLedger, DEFAULT_LEDGER_URL, extractJson, findInLedger, parseLedger, verifyLedger, buildFleet, evaluatePolicy, fleetHtml, parsePolicy, redactCommand, redactUrl, renderFleet, renderVerdict, subjectFromResult, type Policy, appendTestCase, lintPaths, lintSarif, analyseSetup, configLocations, parseClientConfig, renderSetup, type ServerScan, buildAllowlist, buildAttestation, compileContract, diffLocks, docsFor, ENGINE_VERSION, loadEmbeddedPacks, loadPackDir, parseTestCases, renderFix, runTrustCheck, sanitizeText, toolsLock, type Result, type Severity, type ToolsLock } from "@saktum/testkit-core";
import { connect } from "@saktum/transports";
import { runDoctor } from "./doctor.js";
import { parseTarget } from "@saktum/transports";

const SEV: Severity[] = ["critical", "high", "medium", "low", "info"];

/** Load a policy file and the allowlist it names (relative to the policy file). */
async function loadPolicy(file: string): Promise<{ policy: Policy; allow?: Set<string> }> {
  const { readFileSync: rf, existsSync: ex } = await import("node:fs");
  const { dirname, resolve } = await import("node:path");
  if (!ex(file)) throw new Error(`Policy file not found: ${file}`);
  // v0.15: signed, change-controlled policies. A signature file next to the policy is always verified; organisations can
  // require named approvers with SAKTUM_POLICY_APPROVERS (comma-separated did:keys) and SAKTUM_POLICY_MIN.
  const text = rf(file, "utf8"), sig = `${file}.sig.json`, approvers = (process.env.SAKTUM_POLICY_APPROVERS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (ex(sig) || approvers.length) {
    const { verifyPolicy } = await import("@saktum/testkit-core");
    const v = verifyPolicy(text, ex(sig) ? (JSON.parse(rf(sig, "utf8")) as unknown[]) : [], { approvers, min: Number(process.env.SAKTUM_POLICY_MIN ?? (approvers.length ? 1 : 1)) });
    if (!v.ok) throw new Error(`Refusing the policy ${file}: ${v.reason}.`);
  }
  const policy = await parsePolicy(text);
  let allow: Set<string> | undefined;
  if (policy.allowlist) {
    const path = resolve(dirname(file), policy.allowlist);
    if (!ex(path)) throw new Error(`The policy's allowlist was not found: ${policy.allowlist}`);
    allow = new Set((JSON.parse(rf(path, "utf8")) as { allowed: { toolsFingerprint?: string }[] }).allowed.map((a) => a.toolsFingerprint).filter((f): f is string => Boolean(f)));
  }
  return { policy, allow };
}

/** Read a ledger from a file or an https URL. */
async function readLedgerText(src: string): Promise<string> {
  if (/^https:\/\//.test(src)) { const r = await fetch(src, { headers: { "User-Agent": "saktum" } }); if (!r.ok) throw new Error(`Could not read the ledger (HTTP ${r.status})`); return r.text(); }
  const { readFileSync: rf, existsSync: ex } = await import("node:fs");
  return ex(src) ? rf(src, "utf8") : "";
}

/** First run: `saktum` with no command shows the main journeys instead of the full command list. */
export const WELCOME = `Saktum \u2014 rules and proof for AI agents. Open source; runs here; uploads nothing.

What would you like to do? Start with your coding agent:
  1. See its year, in one card      npx saktum wrapped        (Claude Code and Codex history)
  2. See each action, vs. rules     npx saktum replay
  3. Check its instruction files    npx saktum check --agent-files .
  4. Put rules on it                npx saktum rules init --git-hooks   (Claude Code, Cursor, git)
  5. Every agent, live              npx saktum ui

MCP servers and tools:
  6. Test an MCP server             npx saktum check -- npx -y some-mcp-server
  7. Start a new MCP server         npx saktum init my-server --lang ts   (or --lang py)
  8. Let your coding agent test     claude mcp add saktum -- npx -y saktum mcp
  9. What your agents can reach     npx saktum exposure --html exposure.html
 10. Check an existing set-up       npx saktum scan-config

All commands: npx saktum --help \u00b7 Guide: https://saktum.vercel.app \u00b7 See it in 60 seconds: npx saktum demo
`;
const bundledPacks = fileURLToPath(new URL("../../../packs/", import.meta.url));
/** A secret given as env:VAR (recommended) or literally. */
const secretFrom = (spec: string) => { if (spec.startsWith("env:")) { const v = process.env[spec.slice(4)]; if (!v) throw new Error(`Environment variable ${spec.slice(4)} is not set.`); return v; } return spec; };
const collect = (v: string, acc: string[]) => [...acc, v];
const parseHeaders = (hs: string[]) => Object.fromEntries(hs.map((h) => { const i = h.indexOf(":"); if (i < 1) throw new Error(`--header must look like "Name: value"`); return [h.slice(0, i).trim(), h.slice(i + 1).trim()]; }));
const parseEnv = (kvs: string[]) => Object.fromEntries(kvs.map((kv) => { const i = kv.indexOf("="); if (i < 1) throw new Error(`--env must look like NAME=VALUE`); return [kv.slice(0, i), kv.slice(i + 1)]; }));

export async function main(argv = process.argv): Promise<number> {
  let exitCode = 0;
  const program = new Command().name("saktum").version(ENGINE_VERSION).description("Saktum Check: test MCP servers for trust (conformance, sign-in, security), functional behaviour, performance and agent readiness.").exitOverride()
    // Options after the server's name belong to the server, so "saktum check npx -y pkg" works even when a shell
    // (PowerShell calling the npx shim, for example) drops the "--" separator.
    .enablePositionalOptions();

  type CheckOpts = { packs?: string; out: string; html?: string; failOn: Severity; active: boolean; key?: string; env: string[]; header: string[]; pricePerMtok: string; call: string[]; tests?: string; ignore: string[]; badge?: string; sarif?: string; sarifAnchor: string; baseline?: string; updateBaseline: boolean; watch: boolean; watchDir: string; policy?: string };
  const withCheckOptions = (c: Command, testsDefault?: string) => c
    .option("--packs <dir>", "directory of packs (default: the built-in packs)")
    .option("--out <file>", "signed JSON result", "saktum-report.json")
    .option("--html <file>", "also write an HTML report")
    .option("--badge <file>", "also write a README badge (SVG) with the trust and agent-readiness grades")
    .option("--sarif <file>", "also write SARIF 2.1.0 for GitHub code scanning")
    .option("--sarif-anchor <path>", "file that SARIF results point to in your repository", "package.json")
    .option("--baseline <file>", "fail only on findings that are not in this baseline file (accepted existing findings)")
    .option("--update-baseline", "write the current failed checks to the --baseline file and exit successfully", false)
    .option("--policy <file>", "your organisation's policy (saktum-policy.yaml): exit 1 if the server violates it")
    .option("--watch", "re-run whenever a file changes (development loop; Ctrl+C to stop)", false)
    .option("--watch-dir <dir>", "folder to watch with --watch", ".")
    .option("--fail-on <severity>", "exit 1 if any failure at or above this severity", "high")
    .option("--active", "call tools and measure load (only against servers you own; read-only tools unless named with --call)", false)
    .option("--call <tool>", "with --active: also call this tool even if it is not annotated read-only (repeatable)", collect, [] as string[])
    .option("--tests <file>", "run your test cases (YAML or JSON, see docs/TESTS.md)", testsDefault)
    .option("--ignore <check=reason>", "ignore a check, with a reason shown in the report; check IDs may end with * (repeatable)", collect, [] as string[])
    .option("--key <path>", "signing key file (created on first use)")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable); your own environment is never passed", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server, e.g. \"Authorization: Bearer <token>\" (repeatable)", collect, [] as string[])
    .option("--price-per-mtok <usd>", "your model's price per million input tokens, for the context-cost estimate", "3");

  const runCheckCommand = async (targetParts: string[], o: CheckOpts): Promise<number> => {
    if (!SEV.includes(o.failOn)) throw new Error(`--fail-on must be one of ${SEV.join(", ")}`);
    const price = Number(o.pricePerMtok);
    if (!Number.isFinite(price) || price < 0) throw new Error("--price-per-mtok must be a number of US dollars, e.g. 3");
    const ignore = o.ignore.map((x) => { const i = x.indexOf("="); if (i < 1 || !x.slice(i + 1).trim()) throw new Error(`--ignore must look like check.id="reason" (a reason is required)`); return { check: x.slice(0, i).trim(), reason: x.slice(i + 1).trim() }; });
    let testCases;
    if (o.tests) {
      if (!existsSync(o.tests)) throw new Error(`Test file not found: ${o.tests}. See docs/TESTS.md for the format.`);
      testCases = await parseTestCases(readFileSync(o.tests, "utf8"));
    }
    const target = parseTarget(targetParts);
    if (target.kind === "stdio" && o.env.length) target.env = parseEnv(o.env);
    if (target.kind === "streamable-http" && o.header.length) target.headers = parseHeaders(o.header);
    const packs = o.packs ? loadPackDir(o.packs) : existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
    let result: Result;
    try {
      result = await runTrustCheck(target, { packs, mode: o.active ? "active" : "passive", pricePerMTokUsd: price, callTools: o.call, testCases, ignore });
    } catch (e) {
      process.stderr.write(`Could not connect to ${sanitizeText(targetParts.join(" "), 120)}: ${sanitizeText((e as Error).message, 300)}\n`);
      process.stderr.write(`Hint: run ${process.env.npm_command === "exec" ? `npx -y saktum@${ENGINE_VERSION}` : "saktum"} doctor ${targetParts[0]?.startsWith("http") ? "" : "-- "}${sanitizeText(targetParts.join(" "), 120)} to see why.\n`);
      return 2;
    }
    const signed = signDocument(result, loadOrCreateKey(o.key)) as Result;
    writeFileSync(o.out, JSON.stringify(signed, null, 2));
    if (o.html) writeFileSync(o.html, renderHtml(signed));
    if (o.badge) writeFileSync(o.badge, badgeSvg(signed));
    const keyOf = (f: { check: string; subject?: string }) => `${f.check}:${f.subject ?? ""}`;
    const failing = signed.findings.filter((f) => f.status === "fail" && !f.suppressed);
    let accepted = new Set<string>();
    if (o.baseline && o.updateBaseline) {
      writeFileSync(o.baseline, JSON.stringify({ baselineFormat: "0.1", createdAt: new Date().toISOString(), accepted: failing.map((f) => ({ check: f.check, subject: f.subject, severity: f.severity, title: f.title })) }, null, 2) + "\n");
      process.stdout.write(`Wrote baseline ${sanitizeText(o.baseline)} accepting ${failing.length} existing finding(s). Commit it; later runs fail only on new findings.\n`);
    } else if (o.baseline && existsSync(o.baseline)) {
      accepted = new Set((JSON.parse(readFileSync(o.baseline, "utf8")) as { accepted: { check: string; subject?: string }[] }).accepted.map(keyOf));
    }
    if (o.sarif) writeFileSync(o.sarif, JSON.stringify(toSarif(signed, o.sarifAnchor, accepted), null, 2) + "\n");
    process.stdout.write(renderTerminal(signed) + "\n");
    process.stdout.write(`\nSigned result: ${sanitizeText(o.out)}  (verify with: saktum verify ${sanitizeText(o.out)})${o.badge ? `\nBadge: ${sanitizeText(o.badge)}` : ""}\n`);
    const threshold = SEV.indexOf(o.failOn);
    if (o.updateBaseline) return 0;
    if (o.policy) {
      const { policy, allow } = await loadPolicy(o.policy);
      const verdict = evaluatePolicy(subjectFromResult(signed), policy, allow);
      process.stdout.write(`\nPOLICY${policy.name ? ` (${sanitizeText(policy.name, 80)})` : ""}\n${renderVerdict(verdict)}\n`);
      if (!verdict.compliant) return 1;
    }
    const newFails = failing.filter((f) => !accepted.has(keyOf(f)));
    if (accepted.size) process.stdout.write(`Baseline: ${failing.length - newFails.length} accepted finding(s) ignored for the exit code; ${newFails.length} new.\n`);
    return newFails.some((f) => SEV.indexOf(f.severity) <= threshold) ? 1 : 0;
  };

  withCheckOptions(program.command("check").passThroughOptions()
    .description("Test an MCP server: a URL, or the command that starts a local server (after --)")
    .argument("<target...>", "https://host/mcp  or  -- node server.js"))
    .action(async (targetParts: string[], o: CheckOpts) => {
      // v0.18: warn about look-alike package names before running anything (ASI04).
      const pkg = targetParts.find((p, i) => i > 0 && !p.startsWith("-") && /^(npx|uvx|pnpx|bunx)$/.test(targetParts[0] ?? "") && /[a-z]/i.test(p));
      const look = pkg ? lookalikeOf(pkg.replace(/@[\d^~].*$/, "")) : undefined;
      if (look) process.stderr.write(`\u26a0 "${sanitizeText(pkg!, 80)}" looks like the popular package "${look}". Check the name carefully before trusting it (a common supply-chain trick).\n`);
      exitCode = o.watch ? await watchLoop(targetParts, o) : await runCheckCommand(targetParts, o); });

  /** Development loop: run, then re-run on every change (ignoring dependencies, builds and reports). */
  const watchLoop = async (targetParts: string[], o: CheckOpts): Promise<number> => {
    const { watch } = await import("node:fs");
    let timer: NodeJS.Timeout | undefined, running = false, again = false;
    const once = async () => {
      if (running) { again = true; return; }
      running = true;
      process.stdout.write(`\n\u2500\u2500 ${new Date().toLocaleTimeString()} \u2500\u2500\n`);
      try { await runCheckCommand(targetParts, o); } catch (e) { process.stderr.write(`${sanitizeText((e as Error).message, 300)}\n`); }
      running = false;
      if (again) { again = false; await once(); }
    };
    await once();
    process.stdout.write(`\nWatching ${sanitizeText(o.watchDir)} for changes (Ctrl+C to stop).\n`);
    watch(o.watchDir, { recursive: true }, (_e, f) => {
      const name = String(f ?? "");
      if (/(^|[\\/])(node_modules|\.git|dist|build|\.venv|__pycache__)([\\/]|$)|saktum-report|\.sarif$/.test(name)) return;
      clearTimeout(timer); timer = setTimeout(() => void once(), 600);
    });
    return new Promise<number>(() => undefined);
  };

  withCheckOptions(program.command("test")
    .description("Run your test cases (saktum.tests.yaml by default) plus every check, against a server")
    .argument("<target...>", "https://host/mcp  or  -- node server.js"), "saktum.tests.yaml")
    .action(async (targetParts: string[], o: CheckOpts) => { exitCode = await runCheckCommand(targetParts, o); });

  program.command("checks")
    .description("List every check: what it tests, the standard behind it, and when it runs")
    .option("--markdown", "print a Markdown table (as in docs/CHECKS.md)", false)
    .option("--packs <dir>", "directory of packs (default: the built-in packs)")
    .action((o: { markdown: boolean; packs?: string }) => {
      const packs = o.packs ? loadPackDir(o.packs) : existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
      process.stdout.write(checksTable(packs, o.markdown));
    });


  /** Connect to a target and list its tools (for the provider toolkit commands). */
  const listTarget = async (targetParts: string[], env: string[], header: string[]) => {
    const target = parseTarget(targetParts);
    if (target.kind === "stdio" && env.length) target.env = parseEnv(env);
    if (target.kind === "streamable-http" && header.length) target.headers = parseHeaders(header);
    const s = await connect(target);
    try { return { target, tools: await s.listTools(), server: s.serverInfo as Record<string, unknown> | undefined }; } finally { await s.close(); }
  };

  program.command("fix")
    .description("Suggest annotations (and other quick fixes) for every tool, as code to paste")
    .argument("<target...>", "https://host/mcp  or  -- node server.js")
    .option("--format <ts|py|json>", "code style: TypeScript SDK, Python SDK, or JSON", "ts")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (targetParts: string[], o: { format: "ts" | "py" | "json"; env: string[]; header: string[] }) => {
      const { tools } = await listTarget(targetParts, o.env, o.header);
      process.stdout.write(renderFix(tools, o.format));
    });

  program.command("snapshot")
    .description("Write a lock file of the server's tools, to detect breaking or silent changes later with saktum diff")
    .argument("<target...>", "https://host/mcp  or  -- node server.js")
    .option("--out <file>", "lock file", "saktum.lock.json")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (targetParts: string[], o: { out: string; env: string[]; header: string[] }) => {
      const { tools, server } = await listTarget(targetParts, o.env, o.header);
      writeFileSync(o.out, JSON.stringify(toolsLock(tools, server), null, 2) + "\n");
      process.stdout.write(`Wrote ${sanitizeText(o.out)} with ${tools.length} tools. Commit it; run saktum diff in CI to catch breaking or silent changes.\n`);
    });

  program.command("diff")
    .description("Compare tools with a lock file: breaking changes, risky changes (silent tool changes), additions, and the version bump they need")
    .argument("<lock>", "the lock file written by saktum snapshot")
    .argument("[target...]", "a second lock file, or the server to compare (after --)")
    .option("--allow-breaking", "do not fail on breaking or risky changes", false)
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (lock: string, rest: string[], o: { allowBreaking: boolean; env: string[]; header: string[] }) => {
      const before = JSON.parse(readFileSync(lock, "utf8")) as ToolsLock;
      const after = rest.length === 1 && rest[0]!.endsWith(".json") ? (JSON.parse(readFileSync(rest[0]!, "utf8")) as ToolsLock) : { tools: (await listTarget(rest, o.env, o.header)).tools };
      const d = diffLocks(before, after);
      const mark = { breaking: "\u2717 BREAKING", risky: "! REVIEW  ", addition: "+ ADDED   ", change: "~ CHANGED " };
      for (const c of d.changes) process.stdout.write(`${mark[c.kind]} ${sanitizeText(c.tool, 60)}: ${sanitizeText(c.detail, 200)}\n`);
      process.stdout.write(`\n${d.summary}\n`);
      exitCode = !o.allowBreaking && d.changes.some((c) => c.kind === "breaking" || c.kind === "risky") ? 1 : 0;
    });

  program.command("docs")
    .description("Generate a Markdown tools table and ready-to-paste client configuration")
    .argument("<target...>", "https://host/mcp  or  -- npx -y your-package")
    .option("--name <name>", "server name in the client configuration")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (targetParts: string[], o: { name?: string; env: string[]; header: string[] }) => {
      const { target, tools, server } = await listTarget(targetParts, o.env, o.header);
      const name = o.name ?? String(server?.["name"] ?? "server");
      process.stdout.write(docsFor(tools, name, target.kind === "stdio" ? { command: target.command, args: target.args } : { url: target.url }));
    });

  program.command("packet")
    .description("Turn a signed result into a printable security packet for customers' security reviews")
    .argument("<result>", "a signed result (saktum-report.json)")
    .option("--out <file>", "HTML packet (print to PDF from a browser)", "saktum-security-packet.html")
    .action((file: string, o: { out: string }) => {
      const doc = JSON.parse(readFileSync(file, "utf8")) as Result & { signature?: unknown };
      const v = verifyDocument(doc);
      if (!v.valid) throw new Error(`The result's signature is not valid (${v.reason}); a packet must be built from an unaltered signed result.`);
      writeFileSync(o.out, renderPacket(doc, v.kid));
      process.stdout.write(`Wrote ${sanitizeText(o.out)}: open it in a browser and print to PDF. Send it with ${sanitizeText(file)} so customers can verify it.\n`);
    });

  program.command("allowlist")
    .description("Build an allowlist for MCP firewalls and gateways from signed results: only servers meeting your criteria, pinned to the tools that were checked")
    .argument("[results...]", "signed results (saktum-report.json files)")
    .option("--from-ledger [source]", "build it from the public Saktum trust ledger (or a ledger file or URL) instead of results")
    .option("--trusted-signers <file>", "with --from-ledger: only accept entries signed by these keys (one did:key per line)")
    .option("--min-trust <grade>", "minimum trust grade", "A")
    .option("--min-readiness <grade>", "minimum agent-readiness grade", "B")
    .option("--allow-critical", "do not exclude servers with a failed critical check", false)
    .option("--out <file>", "allowlist file", "saktum-allowlist.json")
    .action(async (files: string[], o: { minTrust: string; minReadiness: string; allowCritical: boolean; out: string; fromLedger?: string | boolean; trustedSigners?: string }) => {
      if (o.fromLedger) {
        const entries = parseLedger(await readLedgerText(typeof o.fromLedger === "string" ? o.fromLedger : DEFAULT_LEDGER_URL));
        const check = verifyLedger(entries);
        if (!check.ok) throw new Error(`The ledger does not verify: ${check.errors[0]}`);
        const signers = o.trustedSigners ? new Set(readFileSync(o.trustedSigners, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) : undefined;
        const list = allowlistFromLedger(entries, { minTrust: o.minTrust.toUpperCase(), minReadiness: o.minReadiness.toUpperCase(), trustedSigners: signers });
        writeFileSync(o.out, JSON.stringify(list, null, 2) + "\n");
        process.stdout.write(`Ledger verified (${check.count} entries). Wrote ${sanitizeText(o.out)}: ${list.allowed.length} allowed, ${list.excluded.length} excluded.\n`);
        return;
      }
      if (!files.length) throw new Error("Give signed results, or use --from-ledger.");
      const inputs = files.map((f) => {
        const doc = JSON.parse(readFileSync(f, "utf8")) as Result;
        const v = verifyDocument(doc);
        if (!v.valid) throw new Error(`${f}: signature not valid (${v.reason}); only unaltered signed results can be allowlisted.`);
        return { result: doc, signedBy: v.kid };
      });
      const list = buildAllowlist(inputs, { minTrust: o.minTrust.toUpperCase(), minReadiness: o.minReadiness.toUpperCase(), noFailedCritical: !o.allowCritical });
      writeFileSync(o.out, JSON.stringify(list, null, 2) + "\n");
      for (const a of list.allowed) process.stdout.write(`\u2713 ${sanitizeText(a.server, 60)} ${sanitizeText(a.version ?? "", 20)}  trust ${a.trustGrade} \u00b7 readiness ${a.readinessGrade} \u00b7 ${a.toolCount} tools pinned\n`);
      for (const x of list.excluded) process.stdout.write(`\u2717 ${sanitizeText(x.server, 60)}: ${sanitizeText(x.reason, 200)}\n`);
      process.stdout.write(`\nWrote ${sanitizeText(o.out)}: ${list.allowed.length} allowed, ${list.excluded.length} excluded.\n`);
    });

  program.command("init")
    .description("Start a new MCP server that is trustworthy by default (annotations, output schema, test cases, CI, agent rules)")
    .argument("[dir]", "folder to create the project in", ".")
    .option("--lang <ts|py>", "TypeScript (MCP SDK) or Python (FastMCP)", "ts")
    .option("--name <name>", "server name")
    .action(async (dir: string, o: { lang: string; name?: string }) => {
      const { initProject } = await import("./init.js");
      const { basename, resolve } = await import("node:path");
      const lang = o.lang === "py" ? "py" : "ts";
      const files = initProject(dir, lang, o.name ?? basename(resolve(dir)));
      process.stdout.write(`Created ${files.length} files in ${sanitizeText(dir)}:\n${files.map((f) => `  ${f}`).join("\n")}\n\nNext:\n`
        + (lang === "ts" ? `  cd ${sanitizeText(dir)} && npm install\n  npx saktum test -- npx tsx src/index.ts\n` : `  cd ${sanitizeText(dir)}\n  npx saktum test -- uv run server.py\n`)
        + `  Coding agents: AGENTS.md holds the rules they should follow.\n`);
    });

  program.command("lint")
    .description("Static checks on tool registrations in your source code (TypeScript and Python MCP SDKs), with file and line")
    .argument("[paths...]", "files or folders (default: the current folder)")
    .option("--sarif <file>", "also write SARIF 2.1.0 (for GitHub code scanning and editors)")
    .option("--strict", "exit 1 on warnings as well as errors", false)
    .action((paths: string[], o: { sarif?: string; strict: boolean }) => {
      const findings = lintPaths(paths.length ? paths : ["."], process.cwd());
      for (const f of findings) process.stdout.write(`${sanitizeText(f.file)}:${f.line}: ${f.severity} ${f.check}: ${sanitizeText(f.message, 300)}\n    fix: ${sanitizeText(f.fix, 200)}\n`);
      process.stdout.write(findings.length ? `\n${findings.length} finding(s) in tool definitions.\n` : "No problems found in tool definitions (files importing an MCP SDK).\n");
      if (o.sarif) writeFileSync(o.sarif, JSON.stringify(lintSarif(findings, ENGINE_VERSION), null, 2) + "\n");
      exitCode = findings.some((f) => f.severity === "error" || o.strict) ? 1 : 0;
    });

  program.command("call")
    .description("Call one tool and show the result; --save-test turns the call into a test case (save as test)")
    .argument("<tool>", "tool name")
    .argument("<target...>", "https://host/mcp  or  -- node server.js")
    .option("--args <json>", "arguments as JSON", "{}")
    .option("--save-test <id>", "append this call and its result as a test case")
    .option("--tests <file>", "test file to append to", "saktum.tests.yaml")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (toolName: string, targetParts: string[], o: { args: string; saveTest?: string; tests: string; env: string[]; header: string[] }) => {
      let args: Record<string, unknown>;
      try { args = JSON.parse(o.args) as Record<string, unknown>; } catch { throw new Error("--args must be JSON, for example '{\"city\":\"Toronto\"}'"); }
      const target = parseTarget(targetParts);
      if (target.kind === "stdio" && o.env.length) target.env = parseEnv(o.env);
      if (target.kind === "streamable-http" && o.header.length) target.headers = parseHeaders(o.header);
      const s = await connect(target);
      let outcome, tool;
      try { tool = (await s.listTools()).find((t) => t.name === toolName); if (!tool) throw new Error(`The server has no tool named ${sanitizeText(toolName, 60)}.`); outcome = await s.callTool(toolName, args); } finally { await s.close(); }
      const text = outcome.kind === "result" ? (outcome.content as { type?: string; text?: string }[] ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n") : "";
      const structured = outcome.kind === "result" ? (outcome as { structuredContent?: Record<string, unknown> }).structuredContent : undefined;
      const isError = outcome.kind !== "result" || outcome.isError === true;
      process.stdout.write(`${isError ? "\u2717 error" : "\u2713 ok"} in ${outcome.latencyMs} ms\n${sanitizeText(outcome.kind === "protocol-error" ? `protocol error ${outcome.code}: ${outcome.message}` : text, 2000)}\n${structured ? `structured: ${sanitizeText(JSON.stringify(structured), 1000)}\n` : ""}`);
      if (o.saveTest) {
        const expect: Record<string, unknown> = { isError };
        const firstLine = text.trim().split("\n")[0]!.slice(0, 60).trim();
        if (!isError && firstLine) expect.textContains = firstLine;
        if (!isError && structured) expect.structured = Object.fromEntries(Object.entries(structured).filter(([, v]) => v === null || typeof v !== "object").slice(0, 5));
        if (!isError && (tool as { outputSchema?: unknown }).outputSchema) expect.outputSchema = true;
        expect.latencyMs = { lt: Math.max(2000, outcome.latencyMs * 5) };
        const tc = { id: o.saveTest, tool: toolName, input: args, ...((tool!.annotations as { readOnlyHint?: boolean } | undefined)?.readOnlyHint === true ? {} : { sideEffects: true }), expect };
        writeFileSync(o.tests, await appendTestCase(existsSync(o.tests) ? readFileSync(o.tests, "utf8") : undefined, tc as never));
        process.stdout.write(`Saved test case ${sanitizeText(o.saveTest, 60)} to ${sanitizeText(o.tests)}. Run: saktum test -- <start command>\n`);
      }
    });

  program.command("scan-config").passThroughOptions()
    .description("Check every MCP server your agents load (Claude Desktop, Claude Code, Cursor, VS Code): total context cost, duplicate tools, unvetted servers")
    .option("--config <file>", "a specific configuration file (repeatable); default: the known locations", collect, [] as string[])
    .option("--yes", "start the servers without asking (they run with the settings in your configuration)", false)
    .option("--turns-per-day <n>", "agent turns a day, for the monthly cost estimate", "50")
    .option("--price-per-mtok <usd>", "your model's price per million input tokens", "3")
    .option("--allowlist <file>", "saktum-allowlist.json: flag servers that are not on it")
    .option("--out <file>", "also write the analysis as JSON (input for saktum fleet)")
    .option("--policy <file>", "your organisation's policy: show which servers violate it")
    .option("--machine <label>", "label for this machine in fleet reports (default: the host name)")
    .action(async (o: { config: string[]; yes: boolean; turnsPerDay: string; pricePerMtok: string; allowlist?: string; out?: string; policy?: string; machine?: string }) => {
      const { homedir } = await import("node:os");
      const locations = o.config.length ? o.config.map((file) => ({ client: "configuration", file })) : configLocations(homedir(), process.cwd(), process.platform, process.env.APPDATA);
      const servers = locations.filter((l) => existsSync(l.file)).flatMap((l) => parseClientConfig(readFileSync(l.file, "utf8"), l.client, l.file)).filter((x) => !x.disabled);
      if (!servers.length) { process.stdout.write("No MCP servers found in the known configuration locations. Point to one with --config <file>.\n"); return; }
      process.stdout.write(`Found ${servers.length} MCP server(s):\n`);
      for (const x of servers) process.stdout.write(`  ${sanitizeText(x.name, 40).padEnd(28)} ${x.client.padEnd(22)} ${x.url ? sanitizeText(x.url, 80) : sanitizeText([x.command, ...(x.args ?? [])].join(" "), 100)}${x.env && Object.keys(x.env).length ? `  (with ${Object.keys(x.env).length} configured setting(s), not shown)` : ""}\n`);
      if (!o.yes) {
        if (!process.stdin.isTTY) { process.stdout.write("\nTo check them, Saktum starts each server with your configured settings. Re-run with --yes to agree.\n"); return; }
        const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
        const answer = await rl.question("\nStart these servers on this machine to check them (passive: no tool is called)? [y/N] ");
        rl.close();
        if (!/^y(es)?$/i.test(answer.trim())) { process.stdout.write("Nothing was started.\n"); return; }
      }
      const packs = existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
      const scans: ServerScan[] = [];
      for (const x of servers) {
        let tools: ServerScan["tools"] = [];
        try {
          const target = x.url ? { kind: "streamable-http" as const, url: x.url, headers: x.headers } : { kind: "stdio" as const, command: x.command!, args: x.args ?? [], env: x.env };
          const r = await runTrustCheck(target, { packs, onTools: (t) => { tools = t; } });
          const subj = subjectFromResult(r, x.name);
          scans.push({ name: x.name, client: x.client, trustGrade: r.grade ?? null, readinessGrade: r.readiness?.grade ?? null, tools, tokens: r.readiness?.contextTokens ?? 0, fingerprint: r.target.toolsFingerprint,
            target: x.url ? redactUrl(x.url) : redactCommand(x.command, x.args), capabilities: subj.capabilities, lethalTrifecta: subj.lethalTrifecta, failedSeverities: subj.failedSeverities });
        } catch (e) { scans.push({ name: x.name, client: x.client, trustGrade: null, readinessGrade: null, tools: [], tokens: 0, target: x.url ? redactUrl(x.url) : redactCommand(x.command, x.args), error: sanitizeText((e as Error).message, 120) }); }
      }
      const allow = o.allowlist ? new Set((JSON.parse(readFileSync(o.allowlist, "utf8")) as { allowed: { toolsFingerprint?: string }[] }).allowed.map((a) => a.toolsFingerprint).filter((f): f is string => Boolean(f))) : undefined;
      const report = analyseSetup(scans, { turnsPerDay: Number(o.turnsPerDay) || 50, pricePerMTokUsd: Number(o.pricePerMtok) || 3, allowlistFingerprints: allow });
      process.stdout.write("\n" + renderSetup(report));
      if (o.policy) {
        const { policy, allow } = await loadPolicy(o.policy);
        process.stdout.write(`\nPOLICY${policy.name ? ` (${sanitizeText(policy.name, 80)})` : ""}\n`);
        for (const sc of scans.filter((x) => !x.error)) process.stdout.write(renderVerdict(evaluatePolicy({ server: sc.name, trustGrade: sc.trustGrade, readinessGrade: sc.readinessGrade, capabilities: sc.capabilities ?? [], lethalTrifecta: Boolean(sc.lethalTrifecta), contextTokens: sc.tokens, failedSeverities: sc.failedSeverities ?? [], toolsFingerprint: sc.fingerprint }, policy, allow)) + "\n");
      }
      const { hostname } = await import("node:os");
      if (o.out) writeFileSync(o.out, JSON.stringify({ ...report, machine: o.machine ?? hostname() }, null, 2) + "\n");
    });

  program.command("vc").description("W3C Verifiable Credentials made by saktum attest --vc").command("verify")
    .description("Verify a Saktum credential (vc+jwt): signature and issuer did:key")
    .argument("<file>", "the .vc.jwt file")
    .action((f: string) => {
      const r = verifyCredentialJwt(readFileSync(f, "utf8"));
      if (r.valid) { const cs = (r.credential.credentialSubject ?? {}) as Record<string, unknown>; process.stdout.write(`\u2713 Valid credential from ${r.issuer}: ${sanitizeText(String(cs.server ?? ""), 80)} trust ${cs.trustGrade ?? "-"}, readiness ${cs.readinessGrade ?? "-"}.\n`); }
      else { process.stdout.write(`\u2717 Not valid: ${r.reason}\n`); exitCode = 1; }
    });

  const ledger = program.command("ledger").description("The public Saktum trust ledger: signed attestations in an append-only, hash-chained log");
  ledger.command("verify")
    .description("Verify every signature and the hash chain of a ledger (default: the public ledger)")
    .argument("[source]", "ledger file or https URL", DEFAULT_LEDGER_URL)
    .action(async (src: string) => {
      const r = verifyLedger(parseLedger(await readLedgerText(src)));
      process.stdout.write(r.ok ? `\u2713 Ledger verified: ${r.count} entries, every signature valid, chain intact.\n` : `\u2717 Ledger does NOT verify:\n${r.errors.slice(0, 10).map((e) => `  ${sanitizeText(e, 200)}`).join("\n")}\n`);
      exitCode = r.ok ? 0 : 1;
    });
  ledger.command("find")
    .description("Find ledger entries for a server name or tool fingerprint")
    .argument("<query>", "server name (or part of it) or tool fingerprint")
    .option("--ledger <source>", "ledger file or https URL", DEFAULT_LEDGER_URL)
    .action(async (q: string, o: { ledger: string }) => {
      const hits = findInLedger(parseLedger(await readLedgerText(o.ledger)), q);
      if (!hits.length) process.stdout.write("No entries found.\n");
      for (const e of hits) process.stdout.write(`#${e.seq} ${sanitizeText(e.subject.server, 80)} ${sanitizeText(e.subject.version ?? "", 20)}  trust ${e.attestation.claims.trustGrade ?? "-"} \u00b7 readiness ${e.attestation.claims.readinessGrade ?? "-"} \u00b7 ${e.attestation.claims.assuranceLevel} \u00b7 checked ${e.attestation.checkedAt.slice(0, 10)} \u00b7 signed by ${e.signer.slice(0, 24)}\u2026\n`);
    });
  ledger.command("pages")
    .description("Generate public passport pages (one per server) and a gallery from a ledger (used by the ledger bot)")
    .argument("[source]", "ledger file or https URL", DEFAULT_LEDGER_URL)
    .option("--out <dir>", "output folder", "passports")
    .action(async (src: string, o: { out: string }) => {
      const entries = parseLedger(await readLedgerText(src));
      const v = verifyLedger(entries);
      if (!v.ok) throw new Error(`The ledger does not verify: ${v.errors[0]}`);
      const { mkdirSync } = await import("node:fs");
      mkdirSync(o.out, { recursive: true });
      const latest = new Map<string, (typeof entries)[number]>();
      for (const e of entries) if (e.attestation) latest.set(e.subject.server, e); // v0.27: network statements share subjects; passports come from attestations
      const { assuranceFor } = await import("@saktum/testkit-core");
      for (const e of [...latest.values()]) writeFileSync(`${o.out}/${passportSlug(e.subject.server)}.html`, renderLedgerPassport(e as never, assuranceFor(entries, e.subject.toolsFingerprint ? { toolsFingerprint: e.subject.toolsFingerprint } : { server: e.subject.server })));
      writeFileSync(`${o.out}/index.html`, renderPassportGallery(entries.filter((x) => x.attestation) as never));
      process.stdout.write(`Wrote ${latest.size} passport page(s) and the gallery to ${sanitizeText(o.out)}.\n`);
    });
  ledger.command("append")
    .description("Append a signed attestation to a ledger file after verifying it (used by the ledger bot)")
    .argument("<input>", "attestation JSON, or a text file (such as an issue body) containing it")
    .requiredOption("--ledger <file>", "ledger file to append to")
    .option("--issue <n>", "issue number that requested it")
    .action((input: string, o: { ledger: string; issue?: string }) => {
      const att = extractJson(readFileSync(input, "utf8"));
      const { text, entry } = ((att as { statementFormat?: string })?.statementFormat ? appendStatement : appendToLedger)(existsSync(o.ledger) ? readFileSync(o.ledger, "utf8") : "", att, { via: "saktum-index issue", ...(o.issue ? { issue: Number(o.issue) } : {}) });
      writeFileSync(o.ledger, text);
      process.stdout.write(`Recorded entry #${entry.seq} for ${sanitizeText(entry.subject.server, 80)} (signed by ${entry.signer}); entry hash ${entry.entryHash}.\n`);
    });

  const agent = program.command("agent").description("Agent identity: give an agent its own key and a mandate signed by its owner");
  agent.command("create")
    .description("Create an agent identity (did:key) and a mandate you sign: allowed servers and tools, destructive actions, expiry")
    .requiredOption("--name <name>", "agent name, for example \"Billing assistant\"")
    .option("--purpose <text>", "what the agent is for")
    .option("--owner-name <name>", "your name or team, shown in receipts")
    .option("--allow-server <name>", "server the agent may use (repeatable; default: any)", collect, [] as string[])
    .option("--allow-tool <name>", "tool the agent may use (repeatable; default: any)", collect, [] as string[])
    .option("--allow-destructive", "allow tools declared destructive", false)
    .option("--autonomy <level>", "notify (only alert), propose (suggest, the user approves) or act (within the limits)", "propose")
    .option("--max <tool.arg=value>", "cap a numeric argument, for example checkout.amount=50 (repeatable)", collect, [] as string[])
    .option("--allow-value <tool.arg=v1,v2>", "allowed values for an argument, for example checkout.currency=CAD (repeatable)", collect, [] as string[])
    .option("--daily-calls <n>", "at most this many actions a day")
    .option("--daily-total <arg=max>", "at most this total a day for an argument, for example amount=200")
    .option("--approve-above <arg=value>", "ask the user above this value, for example amount=25")
    .option("--operator <name>", "who operates the agent (disclosure)")
    .option("--incentives <text>", "incentives that could influence the agent, for example sponsored products (disclosure)")
    .option("--data-use <text>", "what the agent does with the user's data (disclosure)")
    .option("--allow-delegation", "allow the agent to hand work to other agents", false)
    .option("--software <name@version>", "the agent software that will act under this mandate")
    .option("--intent <file>", "instructions as JSON: purpose, actions, rules, preferences, substitution, upsell, approvalTriggers, counterparties, dataSharing (see examples/mandate-grocery.json)")
    .option("--expires <date>", "last valid day, YYYY-MM-DD", new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10))
    .option("--out <file>", "mandate file", "agent-mandate.json")
    .option("--agent-key <file>", "where to keep the agent's own key", "agent-key.json")
    .option("--key <file>", "your (owner's) signing key")
    .option("--quorum <dids>", "named approvers (comma-separated did:keys) who may approve actions alongside the owner")
    .option("--quorum-min <n>", "how many distinct approvers must approve each action", "1")
    .option("--model <provider/model_id>", "bind the model identity into the signed mandate (used by TRACE export)")
    .option("--prompt-file <file>", "bind the system prompt's hash into the signed mandate (drift is refused at runtime)")
    .action((o: { quorum?: string; quorumMin: string; model?: string; promptFile?: string; name: string; purpose?: string; ownerName?: string; allowServer: string[]; allowTool: string[]; allowDestructive: boolean; expires: string; out: string; agentKey: string; key?: string;
      autonomy: string; max: string[]; allowValue: string[]; dailyCalls?: string; dailyTotal?: string; approveAbove?: string; operator?: string; incentives?: string; dataUse?: string; allowDelegation: boolean; intent?: string; software?: string }) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(o.expires)) throw new Error("--expires must be YYYY-MM-DD");
      if (!["notify", "propose", "act"].includes(o.autonomy)) throw new Error("--autonomy must be notify, propose or act");
      const ta = (x: string, flag: string) => { const m2 = /^([^.=]+)\.([^=]+)=(.+)$/.exec(x); if (!m2) throw new Error(`${flag} must look like tool.arg=value`); return { tool: m2[1]!, arg: m2[2]!, value: m2[3]! }; };
      const av = (x: string, flag: string) => { const m2 = /^([^=]+)=(-?[\d.]+)$/.exec(x); if (!m2) throw new Error(`${flag} must look like arg=number`); return { arg: m2[1]!, value: Number(m2[2]) }; };
      const constraints = [...o.max.map((x) => { const t = ta(x, "--max"); return { tool: t.tool, arg: t.arg, max: Number(t.value) }; }), ...o.allowValue.map((x) => { const t = ta(x, "--allow-value"); return { tool: t.tool, arg: t.arg, oneOf: t.value.split(",").map((v) => v.trim()) }; })];
      const dt = o.dailyTotal ? av(o.dailyTotal, "--daily-total") : undefined, aa = o.approveAbove ? av(o.approveAbove, "--approve-above") : undefined;
      const agentKey = loadOrCreateKey(o.agentKey);
      const [mp, ...mm] = (o.model ?? "").split("/");
      const bindings = { ...(o.quorum ? { quorum: { approvers: o.quorum.split(",").map((x) => x.trim()).filter(Boolean), min: Number(o.quorumMin) } } : {}),
        ...(o.model ? { model: { provider: mp ?? "", model_id: mm.join("/") } } : {}), ...(o.promptFile ? { promptHash: sha256Tag(readFileSync(o.promptFile)) } : {}) };
      const m = createMandate({ ...bindings, agentId: agentKey.kid, agentName: o.name, ownerName: o.ownerName, purpose: o.purpose, servers: o.allowServer, tools: o.allowTool, destructive: o.allowDestructive, expires: o.expires,
        autonomy: o.autonomy as "notify" | "propose" | "act", constraints, limits: { ...(o.dailyCalls ? { callsPerDay: Number(o.dailyCalls) } : {}), ...(dt ? { totalPerDay: { arg: dt.arg, max: dt.value } } : {}) },
        approveAbove: aa, disclosures: { ...(o.operator ? { operator: o.operator } : {}), ...(o.incentives ? { incentives: o.incentives } : {}), ...(o.dataUse ? { dataUse: o.dataUse } : {}) }, delegation: o.allowDelegation,
        ...(o.intent ? (JSON.parse(readFileSync(o.intent, "utf8")) as object) : {}) } as never, loadOrCreateKey(o.key));
      if (o.software) {
        const { signature: _old, ...body } = m as unknown as Record<string, unknown> & { agent: Record<string, unknown> };
        body.agent = { ...(body.agent as Record<string, unknown>), software: o.software };
        Object.assign(m, signDocument(body, loadOrCreateKey(o.key)));
      }
      const valid = compileContract("mandate.schema.json");
      if (!valid(m)) throw new Error(`The mandate is not valid: ${(valid.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ")}`);
      writeFileSync(o.out, JSON.stringify(m, null, 2) + "\n");
      for (const line of describeMandate(m as never)) process.stdout.write(`  ${line}\n`);
      process.stdout.write(`Agent ${sanitizeText(o.name, 80)}: ${agentKey.kid}\nMandate signed by ${m.owner.id}, valid until ${o.expires}: ${m.allow.servers ? `servers ${m.allow.servers.join(", ")}` : "any server"}; ${m.allow.tools ? `tools ${m.allow.tools.join(", ")}` : "any tool"}; destructive actions ${m.allow.destructive ? "allowed" : "not allowed"}; autonomy ${m.autonomy}; risk tier ${agentRiskTier(m).tier} (${agentRiskTier(m).note}).\nWrote ${sanitizeText(o.out)} and the agent key ${sanitizeText(o.agentKey)} (keep it private).\n`);
    });
  agent.command("verify")
    .description("Check a mandate: the principal's signature, the operator's countersignature, expiry and revocation")
    .argument("<mandate>", "mandate file")
    .action((f: string) => {
      const m = JSON.parse(readFileSync(f, "utf8")) as Mandate;
      const c = checkMandate(m), op = checkOperator(m as never), rev = revocationOf(m);
      process.stdout.write(c.ok ? `\u2713 Valid mandate for ${sanitizeText(m.agent.name, 80)} (${m.agent.id}), signed by ${m.owner.name ?? m.owner.id}, until ${m.expires}.\n` : `\u2717 ${c.reason}\n`);
      if (op.present) process.stdout.write(op.valid ? `\u2713 Countersigned by the operator ${sanitizeText(op.name ?? "", 80)} (${op.id}).\n` : `\u2717 Operator countersignature: ${op.reason}\n`);
      if (rev) process.stdout.write(`\u2717 Revoked on ${rev.at.slice(0, 10)}${rev.reason ? `: ${sanitizeText(rev.reason, 200)}` : ""}.\n`);
      exitCode = c.ok && (!op.present || op.valid) && !rev ? 0 : 1;
    });
  agent.command("cosign")
    .description("As the operator (who runs the agent and is accountable), countersign a principal's mandate")
    .argument("<mandate>", "mandate file (updated in place)")
    .requiredOption("--name <operator>", "the operator's name")
    .option("--key <path>", "the operator's signing key (created if missing)", "saktum-operator-key.json")
    .action((f: string, o: { name: string; key: string }) => {
      const m = JSON.parse(readFileSync(f, "utf8")) as Mandate;
      if (!checkMandate(m).ok) throw new Error("The mandate is not valid; it cannot be countersigned.");
      const signed = cosignMandate(m, loadOrCreateKey(o.key), o.name);
      writeFileSync(f, JSON.stringify(signed, null, 2) + "\n");
      process.stdout.write(`Countersigned by ${sanitizeText(o.name, 80)} (${loadOrCreateKey(o.key).kid}). Check: npx saktum agent verify ${sanitizeText(f)}\n`);
    });
  agent.command("approve")
    .description("As the mandate's owner or one of its named approvers, approve exactly one pending action (by its request id), for a limited time, once")
    .argument("<request-id>", "the approval request id from the blocked call (apr_...)")
    .requiredOption("--mandate <file>", "the mandate")
    .option("--key <path>", "your signing key: the owner's, or a named approver's when two people must approve")
    .option("--minutes <n>", "how long the approval stays valid", "60")
    .option("--approvals <file>", "approvals file the proxy reads (default ~/.saktum/approvals.json)")
    .option("--force", "approve a request id that is not pending yet (approving in advance)", false)
    .action((rid: string, o: { mandate: string; key?: string; minutes: string; approvals?: string; force?: boolean }) => {
      // v0.20.1: refuse ids that were never requested, so a typo can't look like a successful approval.
      if (!o.force && !listPending(o.approvals, approvalsRequired(JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate)).some((x) => x.id === rid)) {
        process.stdout.write(`No pending request ${sanitizeText(rid, 60)}. See the waiting requests with: saktum approvals list${o.approvals ? ` --approvals ${sanitizeText(o.approvals, 200)}` : ""}\n(To approve an action in advance, add --force.)\n`); exitCode = 1; return; }
      const m = JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate;
      const a = approveAction(m, rid, loadOrCreateKey(o.key), Number(o.minutes), o.approvals);
      process.stdout.write(`Approved ${sanitizeText(rid, 40)} for ${sanitizeText(m.agent.name, 80)}, valid until ${a.expires}, once. The agent can now retry exactly that action.\n`);
    });
  agent.command("score").description("Trust score (0 to 1000) from the agent's own track record: a summary for people, not a decision input")
    .argument("<receipts>", "receipt log")
    .action(async (f: string) => { const { trustScore } = await import("@saktum/testkit-core"); const t = trustScore(parseReceiptLog(readFileSync(f, "utf8")));
      process.stdout.write(`Trust score ${t.score} (${t.band}): ${t.basis}.\n`); });
  agent.command("reinstate")
    .description("Restart a stopped agent: signed by its owner or operator, naming the human approver and the evidence")
    .argument("<mandate>", "mandate file").requiredOption("--approver <name>", "the named human who approves").requiredOption("--evidence <text>", "why it is safe to restart (incident reference, fix, review)")
    .option("--key <spec>", "the owner's or operator's key")
    .action((f: string, o: { approver: string; evidence: string; key?: string }) => {
      const m = JSON.parse(readFileSync(f, "utf8")) as Mandate; const doc = reinstateMandate(m, loadOrCreateKey(o.key), o.approver, o.evidence);
      process.stdout.write(`Reinstated ${sanitizeText(m.agent.name, 60)}: approved by ${sanitizeText(doc.approver, 60)} at ${doc.at}. Evidence: ${sanitizeText(doc.evidence, 200)}\n`); });
  agent.command("revoke")
    .description("Stop an agent now: every Saktum proxy on this machine refuses calls under this mandate")
    .argument("<mandate>", "mandate file")
    .option("--reason <text>", "why")
    .option("--key <spec>", "sign the revocation as the owner or operator (file, env:VAR, keychain:NAME or exec:PROGRAM)")
    .option("--out <file>", "also write the signed revocation (for a remote list or the ledger)")
    .action((f: string, o: { reason?: string; key?: string; out?: string }) => {
      const m = JSON.parse(readFileSync(f, "utf8")) as Mandate;
      const key = o.key ? loadOrCreateKey(o.key) : undefined;
      const r = revokeMandate(m, o.reason, undefined, key);
      if (o.out && key) writeFileSync(o.out, JSON.stringify(signRevocation(m, key, o.reason), null, 2) + "\n");
      process.stdout.write(`Revoked the mandate for ${sanitizeText(m.agent.name, 80)} at ${r.at}. Its calls are now refused (code: revoked).\n`);
    });

  program.command("proxy").passThroughOptions()
    .description("Put Saktum between an agent and a local MCP server: signed receipts for every tool call, and the agent's mandate observed or enforced")
    .argument("<command...>", "the server command, after --")
    .option("--mandate <file>", "the agent's mandate (from saktum agent create)")
    .option("--agent-key <file>", "the agent's key, which signs receipts", "agent-key.json")
    .option("--enforce", "block calls outside the mandate (default: observe and record only)", false)
    .option("--receipts <file>", "receipt log (append-only, hash-chained)")
    .option("--revocations <file>", "revocation list to honour (default ~/.saktum/revocations.json)")
    .option("--approvals <file>", "signed approvals to honour (default ~/.saktum/approvals.json)")
    .option("--credential <file>", "the agent's credential: its accountability chain is verified on every call")
    .option("--revoked-credentials <file>", "JSON list of revoked credential ids")
    .option("--agreement <file>", "the signed agreement with the provider: calls outside it are refused and every call is metered")
    .option("--wallet <file>", "prepaid token wallet charged per call under the agreement")
    .option("--approval-webhook <url>", "post approval requests to this webhook (Slack, or your own Teams workflow or email relay)")
    .option("--approval-url <url>", "base link of saktum approvals serve, included in approval requests")
    .option("--bindings <file>", "bindings override: JSON { tool: { action, bindings: { arg: field } } } for tools that declare nothing")
    .option("--revocations-url <url>", "a remote revocation list (for example in the ledger) the agent cannot edit")
    .option("--digest-key <spec>", "keyed digests of arguments in receipts: env:VAR (recommended)")
    .option("--pin <fingerprint>", "refuse calls if the server's tools differ from this approved fingerprint (sha256:...)")
    .option("--checkpoint-every <n>", "write a signed checkpoint every n receipts")
    .option("--checkpoint-file <file>", "where checkpoints go (keep it off the agent's machine or ship it)")
    .option("--approval-secret <spec>", "secret shared with approvals serve for single-use, per-request links: env:VAR")
    .option("--quarantine-results", "withhold tool results that contain instructions aimed at the agent or secrets (default: flag them in receipts)", false)
    .option("--on-behalf-of <file>", "the user this agent acts for (their credential): the agent never exceeds that user's permissions")
    .option("--handoff-from <ref>", "the receipt (entry hash) of the agent that handed this work over; recorded on every receipt for provenance")
    .option("--cluster <file>", "a cluster of agents sharing limits: JSON { id, file, limits: [{ field, max, label }] }")
    .option("--breaker <n>", "circuit breaker: stop (revoke) the agent after n consecutive refusals or failures")
    .option("--flows <file>", "toxic-flow rules (JSON array): after reading sensitive data, refuse listed action classes in this session")
    .option("--guard-patterns <file>", "extra hidden-instruction patterns (JSON array of regular expressions), kept out of your published config")
    .option("--prompt-file <file>", "the agent's current system prompt; calls are refused if it differs from the hash bound in the mandate")
    .option("--cedar <file>", "Cedar policies (documented subset): any matching forbid denies; otherwise a permit is required")
    .option("--memory-snapshot <file>", "signed memory snapshot (saktum memory snapshot); calls are refused when the memory drifts")
    .option("--memory-path <path>", "the agent's memory (folder or JSON file) to check against the snapshot")
    .option("--quarantine <signals>", "quarantine (revoke) the agent on behaviour signals: rate,min for refusal share (0.5,10), plus secrets=n and toxic=n (for example 0.5,10,secrets=1,toxic=3)")
    .option("--idp-token <token>", "the user's OIDC token from your identity provider (Okta, Entra); receipts name that user")
    .option("--idp-jwks <file|url>", "the identity provider's JWKS (file or https URL)").option("--idp-issuer <iss>", "expected token issuer").option("--idp-audience <aud>", "expected token audience")
    .option("--idp-require-group <group>", "refuse calls unless the user is in this group or role")
    .option("--notify-webhook <url>", "post approval requests to Slack or any webhook as { text } (Teams and email via your own workflow or relay)")
    .option("--stated-reason", "v0.28, opt-in: ask agents for a short reason on each call (an optional input, removed before the tool runs) and record it in the receipt", false)
    .option("--detector <command>", "a command that flags risky calls (reads {tool, input} as JSON, may print {flag, reason, decision}); can only tighten")
    .option("--model <provider/model_id>", "the model this agent runs on; if its mandate binds another, calls need a person's approval unless a signed model approval covers it")
    .option("--model-approvals <file>", "signed model approvals (saktum model approve --mandate; default ~/.saktum/model-approvals.json)")
    .action(async (parts: string[], o: { detector?: string; model?: string; modelApprovals?: string; mandate?: string; agentKey: string; enforce: boolean; receipts?: string; revocations?: string; approvals?: string; credential?: string; revokedCredentials?: string; agreement?: string; wallet?: string; approvalWebhook?: string; approvalUrl?: string; bindings?: string; revocationsUrl?: string; digestKey?: string; pin?: string; checkpointEvery?: string; checkpointFile?: string; approvalSecret?: string; quarantineResults?: boolean; onBehalfOf?: string; handoffFrom?: string; cluster?: string; breaker?: string; flows?: string; guardPatterns?: string; promptFile?: string; cedar?: string; memorySnapshot?: string; memoryPath?: string; quarantine?: string; idpToken?: string; idpJwks?: string; idpIssuer?: string; idpAudience?: string; idpRequireGroup?: string; notifyWebhook?: string }) => {
      const { homedir } = await import("node:os");
      const { join } = await import("node:path");
      let mandate: Mandate | undefined;
      if (o.mandate) { mandate = JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate; const c = checkMandate(mandate); if (!c.ok) throw new Error(`Mandate refused: ${c.reason}`); }
      const agentKey = loadOrCreateKey(o.agentKey);
      if (mandate && agentKey.kid !== mandate.agent.id) throw new Error("The agent key does not match the mandate's agent.");
      const { runProxy } = await import("./proxy.js");
      exitCode = await runProxy({ ...((o as { statedReason?: boolean }).statedReason ? { statedReason: true } : {}), ...(o.detector ? { detector: o.detector } : {}), ...(o.model ? { model: o.model, modelApprovals: o.modelApprovals ?? join(homedir(), ".saktum", "model-approvals.json") } : {}), command: parts[0]!, args: parts.slice(1), receiptsPath: o.receipts ?? join(homedir(), ".saktum", "receipts.jsonl"), agentKey, mandate, enforce: o.enforce, ...(o.revocations ? { revocationsPath: o.revocations } : {}), ...(o.approvals ? { approvalsPath: o.approvals } : {}),
        ...(o.credential ? { credential: JSON.parse(readFileSync(o.credential, "utf8")) as Credential } : {}), ...(o.revokedCredentials ? { revokedCredentials: JSON.parse(readFileSync(o.revokedCredentials, "utf8")) as string[] } : {}),
        ...(o.agreement ? { agreement: JSON.parse(readFileSync(o.agreement, "utf8")) as Agreement } : {}), ...(o.wallet ? { walletPath: o.wallet } : {}),
        ...(o.approvalWebhook ? { approvalWebhook: o.approvalWebhook } : {}), ...(o.approvalUrl ? { approvalUrl: o.approvalUrl } : {}), ...(o.bindings ? { bindingsOverride: JSON.parse(readFileSync(o.bindings, "utf8")) } : {}),
        ...(o.revocationsUrl ? { revocationsUrl: o.revocationsUrl } : {}), ...(o.digestKey ? { digestKey: secretFrom(o.digestKey) } : {}), ...(o.pin ? { pin: o.pin } : {}),
        ...(o.checkpointEvery && o.checkpointFile ? { checkpointEvery: Number(o.checkpointEvery), checkpointFile: o.checkpointFile } : {}), ...(o.approvalSecret ? { approvalSecret: secretFrom(o.approvalSecret) } : {}), ...(o.quarantineResults ? { quarantineResults: true } : {}), ...(o.onBehalfOf ? { onBehalfOf: JSON.parse(readFileSync(o.onBehalfOf, "utf8")) as Credential } : {}),
        ...(o.handoffFrom ? { handoffFrom: o.handoffFrom } : {}), ...(o.breaker ? { breaker: Number(o.breaker) } : {}), ...(o.promptFile ? { promptHash: sha256Tag(readFileSync(o.promptFile)) } : {}), ...(o.cedar ? { cedar: parseCedar(readFileSync(o.cedar, "utf8")) } : {}),
        ...(o.notifyWebhook ? { notifyWebhook: o.notifyWebhook } : {}), ...(o.idpToken ? { idpUser: await (async () => { try {
          const jwks = o.idpJwks?.startsWith("https://") ? await (await fetch(o.idpJwks, { signal: AbortSignal.timeout(10000) })).json() : JSON.parse(readFileSync(o.idpJwks ?? "", "utf8"));
          const u = verifyOidcToken(o.idpToken!, jwks as { keys: Record<string, unknown>[] }, { issuer: o.idpIssuer, audience: o.idpAudience });
          if (o.idpRequireGroup && !u.groups.includes(o.idpRequireGroup)) return { error: `the user is not in ${o.idpRequireGroup}` };
          return { user: u.user, groups: u.groups }; } catch (e) { return { error: (e as Error).message }; } })() } : {}),
        ...(o.memorySnapshot && o.memoryPath ? { memory: { path: o.memoryPath, snapshot: JSON.parse(readFileSync(o.memorySnapshot, "utf8")) } } : {}),
        ...(o.quarantine ? { quarantine: Object.fromEntries(o.quarantine.split(",").map((part, i) => part.includes("=") ? [part.split("=")[0]!.trim(), Number(part.split("=")[1])] : [i === 0 ? "rate" : "min", Number(part)])) as { rate: number; min: number; secrets?: number; toxic?: number } } : {}),
        ...(o.flows ? { flows: JSON.parse(readFileSync(o.flows, "utf8")) } : {}), ...(o.guardPatterns ? { guardPatterns: (JSON.parse(readFileSync(o.guardPatterns, "utf8")) as string[]).map((p) => new RegExp(p, "i")) } : {}), ...(o.cluster ? { cluster: JSON.parse(readFileSync(o.cluster, "utf8")) } : {}), log: (m) => process.stderr.write(`saktum: ${m}\n`) });
    });

  const receipts = program.command("receipts").description("Signed receipts of agent tool calls (from saktum proxy)");
  receipts.command("verify")
    .description("Verify every receipt's signature and the hash chain")
    .argument("[file]", "receipt log")
    .option("--trust <file>", "trusted keys (JSON: { \"keys\": [\"did:key:...\"] }): establishes who signed")
    .option("--require-countersign <dids>", "comma-separated keys that must have countersigned this log (counterparties or witnesses)")
    .option("--anchor <ledger>", "check that a checkpoint of this log is anchored in this ledger")
    .action(async (f: string | undefined, o: { trust?: string; requireCountersign?: string; anchor?: string }) => {
      const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const file = f ?? join(homedir(), ".saktum", "receipts.jsonl"); const entries = parseReceiptLog(readFileSync(file, "utf8"));
      const r = verifyReceiptLog(entries);
      process.stdout.write(r.ok ? `\u2713 ${r.count} receipts verified: every signature valid, chain intact.\n` : `\u2717 Receipts do NOT verify:\n${r.errors.slice(0, 10).map((e) => `  ${e}`).join("\n")}\n`);
      const trust = o.trust ? (JSON.parse(readFileSync(o.trust, "utf8")) as Trust) : undefined;
      const t = verifyReceiptsWithTrust(entries, trust);
      process.stdout.write(`Outcome: ${t.outcome}: ${OUTCOME_MEANING[t.outcome]}.\n`);
      let ok = r.ok;
      if (o.requireCountersign) { const req = o.requireCountersign.split(",").map((x) => x.trim()).filter(Boolean); const cf = `${file}.countersign.json`;
        const c = verifyCountersigns(entries, existsSync(cf) ? (JSON.parse(readFileSync(cf, "utf8")) as unknown[]) : [], req);
        process.stdout.write(c.ok ? `\u2713 Countersigned by ${c.signers.length} required part${c.signers.length === 1 ? "y" : "ies"}.\n` : `\u2717 Missing countersignature from: ${c.missing.map((k) => k.slice(0, 24) + "...").join(", ")}\n`); ok = ok && c.ok; }
      if (o.anchor) { const anchored = readFileSync(o.anchor, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as { statement?: { type?: string; checkpoint?: { seq: number; head: string } } }; } catch { return {}; } })
          .filter((e) => e.statement?.type === "anchor").map((e) => e.statement!.checkpoint!).filter((cp) => entries.some((x) => x.seq === cp.seq && x.entryHash === cp.head));
        process.stdout.write(anchored.length ? `\u2713 Anchored: a checkpoint at seq ${Math.max(...anchored.map((c) => c.seq))} matches this log's history.\n` : "\u2717 No anchored checkpoint matches this log's history.\n"); ok = ok && anchored.length > 0; }
      exitCode = o.trust ? (ok ? OUTCOME_EXIT[t.outcome] : OUTCOME_EXIT.TAMPERED) : (ok ? 0 : 1);
    });
  receipts.command("anchor").description("Anchor a signed checkpoint of a receipt log in a ledger, so its history cannot be rewritten unnoticed")
    .argument("<file>", "receipt log").requiredOption("--ledger <file>", "ledger (JSON Lines), for example the public trust ledger's docs/ledger/ledger.jsonl").option("--key <spec>", "signing key")
    .action(async (f: string, o: { ledger: string; key?: string }) => { const { makeCheckpoint: mk, appendStatement: app } = await import("@saktum/testkit-core");
      const k = loadOrCreateKey(o.key); const cp = mk(parseReceiptLog(readFileSync(f, "utf8")), k);
      const st = signDocument({ statementFormat: "0.1", type: "anchor", checkpoint: cp }, k);
      const r = app(existsSync(o.ledger) ? readFileSync(o.ledger, "utf8") : "", st, "cli" as never);
      writeFileSync(o.ledger, r.text); process.stdout.write(`Anchored checkpoint (seq ${cp.seq}) as ledger entry #${r.entry.seq}. Publish the ledger (for example to the public trust ledger) so others can check it.\n`); });
  receipts.command("countersign").description("Countersign a receipt log as a counterparty or witness: you attest you saw exactly this history")
    .argument("<file>", "receipt log").option("--key <spec>", "your key")
    .action((f: string, o: { key?: string }) => { const cf = `${f}.countersign.json`; const k = loadOrCreateKey(o.key);
      const list = existsSync(cf) ? (JSON.parse(readFileSync(cf, "utf8")) as unknown[]) : []; list.push(countersignLog(parseReceiptLog(readFileSync(f, "utf8")), k));
      writeFileSync(cf, JSON.stringify(list, null, 2) + "\n"); process.stdout.write(`Countersigned as ${k.kid.slice(0, 24)}...; ${list.length} countersignature(s) in ${sanitizeText(cf)}.\n`); });
  receipts.command("trace-record").description("Emit a TRACE v0.2 Level 0 Trust Record for this session's receipts (verifiable with TRACE tooling)")
    .argument("<file>", "receipt log").option("--model <provider/model_id>", "the model the agent used, if not bound in the mandate (Saktum never invents it)")
    .requiredOption("--mandate <file>", "the agent's mandate (its digest becomes the policy bundle hash)").option("--data-class <class>", "TRACE data class", "internal")
    .option("--key <spec>", "signing key").option("--out <file>", "write here", "session.trace.json")
    .action(async (f: string, o: { model?: string; mandate: string; dataClass: string; key?: string; out: string }) => {
      const mand = JSON.parse(readFileSync(o.mandate, "utf8")) as { model?: { provider: string; model_id: string } };
      const [provider, ...rest] = (o.model ?? (mand.model ? `${mand.model.provider}/${mand.model.model_id}` : "")).split("/"); const { sha256Tag: tag, canonicalize: canon } = await import("@saktum/sign");
      const rec = traceRecord(parseReceiptLog(readFileSync(f, "utf8")), { model: { provider: provider ?? "", model_id: rest.join("/") }, dataClass: o.dataClass,
        policyDigest: tag(canon(JSON.parse(readFileSync(o.mandate, "utf8")))), artifactDigest: tag(readFileSync(process.argv[1]!)), engine: `saktum ${ENGINE_VERSION}` }, loadOrCreateKey(o.key));
      writeFileSync(o.out, JSON.stringify(rec, null, 2) + "\n");
      process.stdout.write(`TRACE Level 0 (software-only) record written to ${sanitizeText(o.out)}: ${(rec as unknown as { tool_transcript: { call_count: number } }).tool_transcript.call_count} calls, signed in TRACE's format. Verifiers must pin the signing key; a software-only record does not prove where it ran.\n`); });
  receipts.command("csv").description("Export a receipt log as CSV for auditors and spreadsheets (with each entry's hash, so rows can be matched to the signed log)")
    .argument("<file>", "receipt log").option("--out <file>", "write here", "receipts.csv")
    .action((f: string, o: { out: string }) => { const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const e = parseReceiptLog(readFileSync(f, "utf8")); const rows = [["seq", "issued_at", "agent", "protocol", "tool", "outcome", "code", "reason", "entry_hash"].join(",")];
      for (const x of e) rows.push([x.seq, x.receipt.issuedAt, x.receipt.envelope.caller.agent ?? "", x.receipt.envelope.protocol, x.receipt.envelope.tool, x.receipt.outcome, x.result.code ?? "", x.receipt.reason, x.entryHash].map(q).join(","));
      writeFileSync(o.out, rows.join("\n") + "\n"); process.stdout.write(`${e.length} receipts written to ${sanitizeText(o.out)}. The signed log remains the evidence; verify it with saktum receipts verify.\n`); });
  receipts.command("export")
    .description("Export receipts as OpenTelemetry traces (OTLP/JSON) for your observability or security tools")
    .argument("[file]", "receipt log")
    .option("--otel <file>", "write OTLP/JSON traces to this file", "saktum-receipts.otlp.json")
    .option("--endpoint <url>", "also send them to an OpenTelemetry collector (OTLP/HTTP), for example http://localhost:4318")
    .action(async (f: string | undefined, o: { otel: string; endpoint?: string }) => {
      const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const entries = parseReceiptLog(readFileSync(f ?? join(homedir(), ".saktum", "receipts.jsonl"), "utf8"));
      const v = verifyReceiptLog(entries);
      const otlp = receiptsToOtlp(entries, { verified: v.ok, version: ENGINE_VERSION });
      writeFileSync(o.otel, JSON.stringify(otlp, null, 2) + "\n");
      process.stdout.write(`Wrote ${entries.length} span(s) to ${sanitizeText(o.otel)} (receipts ${v.ok ? "verified" : "DO NOT verify"}).\n`);
      if (o.endpoint) {
        const url = o.endpoint.replace(/\/+$/, "") + "/v1/traces";
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(otlp) });
        process.stdout.write(`Sent to ${sanitizeText(url)}: HTTP ${res.status}\n`);
        if (!res.ok) exitCode = 1;
      }
    });
  receipts.command("view")
    .description("One verified view across many agents' receipt logs (for example collected in a shared folder)")
    .argument("<files...>", "receipt logs").option("--html <file>", "output", "saktum-receipts.html")
    .action((fs3: string[], o: { html: string }) => {
      const logs = fs3.map((f) => { const e = parseReceiptLog(readFileSync(f, "utf8")); return { name: f, verified: verifyReceiptLog(e).ok, entries: e.map((x) => ({ at: x.receipt.issuedAt, agent: x.receipt.envelope.caller.agent?.slice(0, 24) ?? "", tool: x.receipt.envelope.tool, outcome: x.receipt.outcome, code: x.result.code ?? "", reason: String(x.receipt.reason ?? ""), tokens: x.result.metering?.tokens ?? 0 })) }; });
      writeFileSync(o.html, renderReceiptsView(logs));
      process.stdout.write(`Combined ${logs.reduce((n, l) => n + l.entries.length, 0)} receipts from ${logs.length} log(s) into ${sanitizeText(o.html)}; ${logs.filter((l) => !l.verified).length} log(s) failed verification.\n`);
      exitCode = logs.every((l) => l.verified) ? 0 : 1;
    });
  receipts.command("conform").description("Check that a receipt log from any implementation follows the Saktum receipt format (docs/RECEIPTS-SPEC.md)")
    .argument("<file>", "receipt log (JSON Lines)")
    .action(async (f: string) => { const { conformReceiptLog } = await import("@saktum/testkit-core");
      const lines = readFileSync(f, "utf8").split("\n").filter((l) => l.trim()); let entries: unknown[] = [];
      try { entries = lines.map((l) => JSON.parse(l)); } catch { process.stdout.write("\u2717 not valid JSON Lines\n"); exitCode = 1; return; }
      const r = conformReceiptLog(entries); for (const c of r.checks) process.stdout.write(`${c.ok ? "\u2713" : "\u2717"} ${c.check} (${sanitizeText(c.detail, 200)})\n`);
      process.stdout.write(r.ok ? "Conformant: this log follows the Saktum receipt format.\n" : "Not conformant.\n"); exitCode = r.ok ? 0 : 1; });
  receipts.command("enforcement").description("For every decision: was it made before the action? (by construction, the proxy decides before forwarding)")
    .argument("<file>", "receipt log")
    .action((f: string) => { const e = parseReceiptLog(readFileSync(f, "utf8")); const ok = verifyReceiptLog(e).ok;
      const ran = e.filter((x) => x.receipt.outcome === "allow"), stopped = e.filter((x) => x.receipt.outcome === "deny"), failed = e.filter((x) => x.receipt.outcome === "error");
      process.stdout.write(`${e.length} decision(s) in a ${ok ? "verified" : "NOT verified"} log:\n  ${ran.length} decided before the action, which then ran\n  ${stopped.length} decided before the action, which never ran\n  ${failed.length} decided before the action, which failed or got no response\n  0 actions without a prior decision (the proxy forwards only after an allow)\n`);
      exitCode = ok ? 0 : 1; });
  receipts.command("trace").description("Follow handoffs between agents: from a receipt, through the logs of the agents it handed work to")
    .argument("<entryHash>", "the receipt to start from").argument("<files...>", "receipt logs of the agents involved")
    .action((start: string, files: string[]) => { const all = files.flatMap((f) => parseReceiptLog(readFileSync(f, "utf8")).map((x) => ({ x, f })));
      const seen = new Set<string>(); let frontier = [start], depth = 0;
      while (frontier.length && depth < 10) { const next: string[] = [];
        for (const h of frontier) { if (seen.has(h)) continue; seen.add(h); const own = all.find((a) => a.x.entryHash === h);
          if (own) process.stdout.write(`${"  ".repeat(depth)}${own.x.receipt.outcome === "deny" ? "\u26d4" : "\u2713"} ${sanitizeText(own.x.receipt.envelope.tool, 40)} by ${sanitizeText(own.x.receipt.envelope.caller.agent?.slice(0, 24) ?? "?", 30)} (${sanitizeText(own.f, 60)})\n`);
          for (const a of all.filter((a) => a.x.result.handoffFrom === h)) { process.stdout.write(`${"  ".repeat(depth + 1)}\u21b3 handed to ${sanitizeText(a.x.receipt.envelope.caller.agent?.slice(0, 24) ?? "?", 30)}: ${a.x.receipt.outcome === "deny" ? "\u26d4" : "\u2713"} ${sanitizeText(a.x.receipt.envelope.tool, 40)} (${sanitizeText(a.f, 60)})\n`); next.push(a.x.entryHash); } }
        frontier = next; depth++; } });
  receipts.command("review").description("The human-review queue: allowed actions sampled for review under supervised autonomy")
    .argument("<file>", "receipt log")
    .action((f: string) => { const e = parseReceiptLog(readFileSync(f, "utf8")).filter((x) => x.result.flags?.includes("review-sampled"));
      for (const x of e) process.stdout.write(`#${x.seq}  ${x.receipt.issuedAt.slice(0, 16).replace("T", " ")}  ${sanitizeText(x.receipt.envelope.tool, 40)}  ${sanitizeText(String(x.receipt.reason ?? ""), 120)}\n`);
      process.stdout.write(`${e.length} action(s) sampled for review.\n`); });
  receipts.command("checkpoint").description("Write a signed checkpoint of a receipt log (keep it elsewhere, so deletions are detectable)")
    .argument("[file]", "receipt log").option("--key <spec>", "signing key").option("--out <file>", "checkpoint file", "saktum-checkpoint.json")
    .action(async (f: string | undefined, o: { key?: string; out: string }) => { const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const cp = makeCheckpoint(parseReceiptLog(readFileSync(f ?? join(homedir(), ".saktum", "receipts.jsonl"), "utf8")), loadOrCreateKey(o.key)); writeFileSync(o.out, JSON.stringify(cp, null, 2) + "\n");
      process.stdout.write(`Checkpoint at receipt ${cp.seq} (${cp.head.slice(0, 20)}...) written to ${sanitizeText(o.out)}.\n`); });
  receipts.command("summary")
    .description("The path, not the answer: which tools were called, how often, in what order, retries, denials, destructive actions")
    .argument("[file]", "receipt log")
    .option("--json", "print JSON", false)
    .action(async (f: string | undefined, o: { json: boolean }) => {
      const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const entries = parseReceiptLog(readFileSync(f ?? join(homedir(), ".saktum", "receipts.jsonl"), "utf8"));
      const v = verifyReceiptLog(entries), s = summariseReceipts(entries);
      if (o.json) { process.stdout.write(JSON.stringify({ verified: v.ok, ...s }, null, 2) + "\n"); return; }
      process.stdout.write(`${s.calls} tool calls by ${s.agents.length} agent(s) on ${s.servers.join(", ") || "-"} \u00b7 receipts ${v.ok ? "verified" : "DO NOT verify"}\n`
        + `  denied ${s.denied} \u00b7 errors ${s.errors} \u00b7 destructive actions allowed ${s.destructiveAllowed}${s.medianLatencyMs !== undefined ? ` \u00b7 median ${s.medianLatencyMs} ms` : ""}\n`
        + s.byTool.map((t) => `  ${t.tool.padEnd(30)} ${t.count}`).join("\n") + "\n"
        + (s.repeatedIdenticalCalls.length ? `  Repeated identical calls (possible retry storms): ${s.repeatedIdenticalCalls.map((r) => `${r.call} \u00d7${r.times}`).join(", ")}\n` : "")
        + `  Order: ${s.order.join(" \u2192 ")}\n`);
    });

  program.command("passport").passThroughOptions()
    .description("A visual passport: for an MCP server (checks it first) or, with --agent, for an agent (mandate and receipt timeline)")
    .argument("[target...]", "the server: https URL, or -- <command that starts it>")
    .option("--agent <mandate>", "make an Agent Passport from this mandate instead")
    .option("--receipts <file>", "with --agent: the agent's receipt log, for the timeline")
    .option("--out <file>", "HTML file", "saktum-passport.html")
    .option("--key <path>", "signing key for the server's result")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (parts: string[], o: { agent?: string; receipts?: string; out: string; key?: string; env: string[]; header: string[] }) => {
      if (o.agent) {
        const m = JSON.parse(readFileSync(o.agent, "utf8")) as Mandate;
        const valid = checkMandate(m);
        let receipts;
        if (o.receipts) {
          const entries = parseReceiptLog(readFileSync(o.receipts, "utf8"));
          const counts = new Map<string, number>();
          for (const e of entries) { const k = `${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`; counts.set(k, (counts.get(k) ?? 0) + 1); }
          receipts = { verified: verifyReceiptLog(entries).ok, summary: summariseReceipts(entries),
            timeline: entries.map((e) => ({ tool: e.receipt.envelope.tool, outcome: e.receipt.outcome, status: e.result.status, repeated: (counts.get(`${e.receipt.envelope.tool}|${e.receipt.envelope.argumentsHash}`) ?? 0) >= 3 })) };
        }
        const rev = revocationOf(m), op = checkOperator(m as never);
        const ts = o.receipts ? trustStatement(parseReceiptLog(readFileSync(o.receipts, "utf8")), receipts?.verified ?? false) : undefined;
        writeFileSync(o.out, renderAgentPassport(m, rev ? { ok: false, reason: `Revoked on ${rev.at.slice(0, 10)}${rev.reason ? `: ${rev.reason}` : ""}` } : valid.ok ? { ok: true } : { ok: false, reason: valid.reason }, receipts, agentRiskTier(m), describeMandate(m as never),
          { operator: op.present && op.valid ? `${op.name} (${op.id})` : undefined, track: ts?.lines,
            maturity: agentMaturity(m as never, { entries: o.receipts ? parseReceiptLog(readFileSync(o.receipts, "utf8")) : [], verified: receipts?.verified, revoked: Boolean(rev) }) }));
        process.stdout.write(`Wrote the Agent Passport for ${sanitizeText(m.agent.name, 80)} to ${sanitizeText(o.out)}. Open it in a browser.\n`);
        return;
      }
      if (!parts.length) throw new Error("Give a server (an https URL, or -- <command>), or use --agent <mandate>.");
      const target = parseTarget(parts);
      if (target.kind === "stdio" && o.env.length) target.env = parseEnv(o.env);
      if (target.kind === "streamable-http" && o.header.length) target.headers = parseHeaders(o.header);
      const packs = existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
      let tools: never[] = [];
      const r = await runTrustCheck(target, { packs, onTools: (t) => { tools = t as never[]; } });
      const signed = signDocument(r, loadOrCreateKey(o.key)) as Result & { signature: { kid: string } };
      writeFileSync(o.out, renderServerPassport(signed, tools));
      writeFileSync(o.out.replace(/\.html?$/i, "") + ".json", JSON.stringify(signed, null, 2));
      process.stdout.write(`Wrote the MCP Server Passport for ${sanitizeText(String(r.target.serverInfo?.["name"] ?? "server"), 80)} to ${sanitizeText(o.out)} (trust ${r.grade ?? "-"}, readiness ${r.readiness?.grade ?? "-"}), and its signed result beside it.\n`);
    });

  program.command("watch").passThroughOptions()
    .description("Continuous monitoring: re-check every server on an allowlist and alert on changed tools, grade drops or unreachable servers")
    .argument("<allowlist>", "saktum-allowlist.json (from saktum allowlist)")
    .option("--out <file>", "write the results as JSON")
    .option("--webhook <url>", "POST a summary to this URL when something changed (for example a chat or incident webhook)")
    .action(async (file: string, o: { out?: string; webhook?: string }) => {
      const list = JSON.parse(readFileSync(file, "utf8")) as { allowed: WatchEntry[] };
      const packs = existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
      const r = await watchAllowlist(list.allowed ?? [], packs);
      const mark = { unchanged: "\u2713", changed: "\u2717", degraded: "!", unreachable: "?" };
      for (const f of r.findings) process.stdout.write(`${mark[f.status]} ${sanitizeText(f.server, 60).padEnd(32)} ${f.status}${f.details.length ? `: ${sanitizeText(f.details.join("; "), 300)}` : ""}\n`);
      process.stdout.write(`\n${r.findings.length} server(s) checked; ${r.alerts} need attention.\n`);
      if (o.out) writeFileSync(o.out, JSON.stringify(r, null, 2) + "\n");
      if (o.webhook && r.alerts) {
        const text = `Saktum watch: ${r.alerts} MCP server(s) need attention. ${r.findings.filter((f) => f.status !== "unchanged").map((f) => `${f.server}: ${f.details.join("; ")}`).join(" | ")}`.slice(0, 3000);
        try { const res = await fetch(o.webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, findings: r.findings }) }); process.stdout.write(`Webhook: HTTP ${res.status}\n`); } catch (e) { process.stderr.write(`Webhook failed: ${sanitizeText((e as Error).message, 200)}\n`); }
      }
      exitCode = r.alerts ? 1 : 0;
    });

  program.command("roi")
    .description("What tool definitions cost your agents a year, and what Saktum's fixes and passports can save (assumptions shown)")
    .option("--tokens-per-turn <n>", "tokens of tool definitions per turn (from saktum check or scan-config)", "5047")
    .option("--turns-per-day <n>", "agent turns a day, per agent", String(ROI_DEFAULTS.turnsPerDay))
    .option("--agents <n>", "number of agents", String(ROI_DEFAULTS.agents))
    .option("--price-per-mtok <usd>", "price per million input tokens", String(ROI_DEFAULTS.pricePerMTok))
    .option("--waste <share>", "share removable by fixes (0 to 1)", String(ROI_DEFAULTS.wasteShare))
    .option("--vendor-reviews <n>", "AI vendor or tool security reviews a year", "0")
    .option("--hours-per-review <n>", "hours per review", String(ROI_DEFAULTS.hoursPerReview))
    .option("--hourly-cost <usd>", "loaded cost per hour", String(ROI_DEFAULTS.hourlyCost))
    .action((o: Record<string, string>) => {
      const n = (k: string) => Number(o[k]);
      const r = roiEstimate({ tokensPerTurn: n("tokensPerTurn"), turnsPerDay: n("turnsPerDay"), agents: n("agents"), pricePerMTok: n("pricePerMtok"), wasteShare: n("waste"), vendorReviews: n("vendorReviews"), hoursPerReview: n("hoursPerReview"), hourlyCost: n("hourlyCost"), reviewTimeSaved: ROI_DEFAULTS.reviewTimeSaved });
      const usd = (x: number) => `$${x.toLocaleString("en-US")}`;
      process.stdout.write(`Tool definitions cost about ${usd(r.annualToolCost)} a year.\nFixes could save about ${usd(r.tokenSavings)} a year${r.reviewSavings ? `; passports could save about ${usd(r.reviewSavings)} of review effort` : ""}.\nTotal: about ${usd(r.totalSavings)} a year.\nAssumptions: ${r.assumptions}.\n`);
    });

  program.command("assess")
    .description("An executive MCP Trust Assessment for an organisation, from a fleet inventory and agent receipts (pilot deliverable)")
    .requiredOption("--fleet <file>", "inventory JSON from saktum fleet --out")
    .option("--org <name>", "organisation name", "Your organisation")
    .option("--receipts <file>", "an agent's receipt log (repeatable)", collect, [] as string[])
    .option("--out <file>", "HTML report (print to PDF from a browser)", "saktum-assessment.html")
    .option("--agents <n>", "agents in production, for the business case", "10")
    .option("--turns-per-day <n>", "turns a day per agent", "1000")
    .option("--price-per-mtok <usd>", "price per million input tokens", "3")
    .option("--vendor-reviews <n>", "AI vendor or tool security reviews a year", "20")
    .option("--agents-inventory <file>", "agent inventory from saktum agents scan --out")
    .action((o: { fleet: string; org: string; receipts: string[]; out: string; agents: string; turnsPerDay: string; pricePerMtok: string; vendorReviews: string; agentsInventory?: string }) => {
      const fleet = JSON.parse(readFileSync(o.fleet, "utf8"));
      const rec = o.receipts.map((f) => { const e = parseReceiptLog(readFileSync(f, "utf8")); return { agent: e[0]?.receipt.envelope.caller.agent?.slice(0, 32) ?? f, summary: summariseReceipts(e), verified: verifyReceiptLog(e).ok }; });
      const distinctTokens = (fleet.servers ?? []).reduce((a: number, x: { tokens?: number }) => a + (x.tokens ?? 0), 0);
      const roi = roiEstimate({ ...ROI_DEFAULTS, tokensPerTurn: distinctTokens, agents: Number(o.agents), turnsPerDay: Number(o.turnsPerDay), pricePerMTok: Number(o.pricePerMtok), vendorReviews: Number(o.vendorReviews) });
      writeFileSync(o.out, renderAssessment(o.org, fleet, rec, roi, crosswalk().map((x) => ({ name: x.name, summary: coverageSummary(x) })), DISCLAIMER, o.agentsInventory ? JSON.parse(readFileSync(o.agentsInventory, "utf8")) : undefined));
      process.stdout.write(`Wrote the MCP Trust Assessment for ${sanitizeText(o.org, 80)} to ${sanitizeText(o.out)}: ${fleet.servers?.length ?? 0} servers, ${fleet.nonCompliant ?? 0} violating policy. Open it in a browser and print to PDF.\n`);
    });

  program.command("fleet")
    .description("Merge scan-config results from many machines into one organisation inventory, checked against your policy")
    .argument("<setups...>", "JSON files written by saktum scan-config --out")
    .option("--policy <file>", "your organisation's policy")
    .option("--out <file>", "inventory as JSON")
    .option("--html <file>", "inventory as an HTML page")
    .action(async (files: string[], o: { policy?: string; out?: string; html?: string }) => {
      const setups = files.map((f) => { const j = JSON.parse(readFileSync(f, "utf8")) as { machine?: string; servers: never[] }; return { machine: j.machine ?? f, servers: j.servers ?? [] }; });
      const pol = o.policy ? await loadPolicy(o.policy) : undefined;
      const fleet = buildFleet(setups, pol?.policy, pol?.allow);
      process.stdout.write(renderFleet(fleet));
      if (o.out) writeFileSync(o.out, JSON.stringify(fleet, null, 2) + "\n");
      if (o.html) writeFileSync(o.html, fleetHtml(fleet));
      exitCode = fleet.nonCompliant ? 1 : 0;
    });

  program.command("bindings")
    .description("How Saktum reads a server's tools (action class, what each argument means), and the _meta block to declare them")
    .argument("<target...>", "https://host/mcp  or  -- node server.js")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .action(async (parts: string[], o: { env: string[] }) => {
      const target = parseTarget(parts);
      if (target.kind === "stdio" && o.env.length) target.env = parseEnv(o.env);
      const s2 = await connect(target);
      let tools: { name: string; description?: string; inputSchema?: unknown; _meta?: Record<string, unknown> }[] = [];
      try { tools = (await s2.listTools()) as never; } finally { await s2.close(); }
      for (const t of tools) {
        const a = actionClass(t), b = bindingsFor(t);
        process.stdout.write(`${sanitizeText(t.name, 60).padEnd(28)} ${a.cls.padEnd(12)} ${b.basis === "declared" ? "declared" : "inferred"}: ${Object.entries(b.bindings).map(([k, f]) => `${k} \u2192 ${f}`).join(", ") || "(no domain arguments)"}\n`);
      }
      const undeclared = tools.filter((t) => !t._meta?.["io.saktum/bindings"]);
      if (undeclared.length) {
        process.stdout.write(`\nTo declare them, add to each tool's definition (MCP tools accept _meta):\n`);
        for (const t of undeclared.slice(0, 5)) process.stdout.write(`  ${t.name}: _meta: ${JSON.stringify({ "io.saktum/action": actionClass(t).cls, "io.saktum/bindings": bindingsFor(t).bindings })}\n`);
      }
    });

  const org = program.command("org").description("Organisations: the root of every accountability chain");
  org.command("init").description("Create your organisation's root identity credential")
    .requiredOption("--name <name>", "organisation name").option("--domain <domain>", "the organisation's domain")
    .option("--key <path>", "the organisation's signing key (created if missing)", "saktum-org-key.json").option("--expires <date>", "YYYY-MM-DD", new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10))
    .option("--out <file>", "credential file", "org-credential.json")
    .action((o: { name: string; domain?: string; key: string; expires: string; out: string }) => {
      const c = organisationRoot({ name: o.name, domain: o.domain, expires: o.expires }, loadOrCreateKey(o.key));
      writeFileSync(o.out, JSON.stringify(c, null, 2) + "\n");
      process.stdout.write(`Organisation ${sanitizeText(o.name, 80)}: ${c.subject.id}. Root credential ${c.id} in ${sanitizeText(o.out)}.\n`);
    });
  const identity = program.command("identity").description("Identity chains: organisation -> people -> agents");
  identity.command("issue").description("Issue a credential to a person or an agent, from your own credential")
    .requiredOption("--from <credential>", "your credential (the organisation's, or one it issued to you)").requiredOption("--key <path>", "your signing key")
    .requiredOption("--type <type>", "member or agent").requiredOption("--name <name>", "the subject's name")
    .option("--subject-key <path>", "the subject's key file (its id is used)").option("--subject <did>", "the subject's did:key")
    .option("--role <role>", "role, for a member").option("--expires <date>", "YYYY-MM-DD", new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10)).option("--out <file>", "credential file", "credential.json")
    .option("--minutes <n>", "short-lived: expire this many minutes from now (overrides --expires)")
    .option("--tools <list>", "comma-separated tools this credential covers (can only narrow down the chain)")
    .option("--max-depth <n>", "how many credentials may follow this one in a chain (0 = no further delegation)")
    .option("--where <field=values>", "resource scope, e.g. legal.case_id=C-7731 (repeatable; values comma-separated; can only narrow)", collect, [] as string[])
    .action((o: { from: string; key: string; type: string; name: string; subjectKey?: string; subject?: string; role?: string; expires: string; out: string; minutes?: string; tools?: string; maxDepth?: string; where: string[] }) => {
      if (o.minutes) o.expires = new Date(Date.now() + Number(o.minutes) * 60_000).toISOString();
      const subject = o.subject ?? (o.subjectKey ? loadOrCreateKey(o.subjectKey).kid : undefined);
      if (!subject) throw new Error("Give --subject <did:key> or --subject-key <file>.");
      const c = issueCredential(JSON.parse(readFileSync(o.from, "utf8")) as Credential, loadOrCreateKey(o.key), { type: o.type as "member" | "agent", id: subject, name: o.name, role: o.role, expires: o.expires , ...(o.tools ? { tools: o.tools.split(",").map((t) => t.trim()).filter(Boolean) } : {}), ...(o.maxDepth !== undefined ? { maxDepth: Number(o.maxDepth) } : {}), ...(o.where?.length ? { where: Object.fromEntries(o.where.map((w) => { const i = w.indexOf("="); if (i < 1) throw new Error(`--where ${w}: use field=value1,value2`); return [w.slice(0, i), w.slice(i + 1).split(",").map((x) => x.trim()).filter(Boolean)]; })) } : {}) });
      writeFileSync(o.out, JSON.stringify(c, null, 2) + "\n");
      process.stdout.write(`Issued ${c.id} to ${sanitizeText(o.name, 80)} (${o.type}). Chain: ${verifyChain(c).path.join(" -> ")}\n`);
    });
  identity.command("verify").description("Walk a credential's chain to its organisation").argument("<credential>")
    .option("--revoked <file>", "JSON list of revoked credential ids")
    .action((f: string, o: { revoked?: string }) => {
      const v = verifyChain(JSON.parse(readFileSync(f, "utf8")) as Credential, { revoked: o.revoked ? JSON.parse(readFileSync(o.revoked, "utf8")) : [] });
      process.stdout.write(v.valid ? `\u2713 ${v.path.join(" -> ")}: accountable organisation ${v.organisation}\n` : `\u2717 ${v.reason}\n`);
      exitCode = v.valid ? 0 : 1;
    });
  identity.command("orphans").description("Agents whose accountability chain is broken (expired, revoked or invalid)").argument("<credentials...>")
    .option("--revoked <file>", "JSON list of revoked credential ids")
    .action((fs: string[], o: { revoked?: string }) => {
      const orphans = findOrphans(fs.map((f) => JSON.parse(readFileSync(f, "utf8")) as Credential), { revoked: o.revoked ? JSON.parse(readFileSync(o.revoked, "utf8")) : [] });
      for (const x of orphans) process.stdout.write(`\u2717 ${sanitizeText(x.agent, 80)} (${x.id}): ${x.reason}\n`);
      process.stdout.write(`${orphans.length} orphaned agent(s).\n`);
      exitCode = orphans.length ? 1 : 0;
    });
  const manifest = program.command("manifest").description("What a server offers, signed by its publisher");
  manifest.command("create").description("Build and sign a manifest from a server's tools (with its grades and risk tier)")
    .argument("<target...>", "https://host/mcp  or  -- node server.js").requiredOption("--publisher <name>", "publishing organisation").option("--domain <domain>")
    .option("--key <path>", "the publisher's signing key", "saktum-publisher-key.json").option("--per-call <tokens>", "default tokens per call", "1")
    .option("--rate <tool=tokens>", "tokens for one tool (repeatable)", collect, [] as string[]).option("--out <file>", "manifest file", "saktum-manifest.json")
    .action(async (parts: string[], o: { publisher: string; domain?: string; key: string; perCall: string; rate: string[]; out: string }) => {
      const target = parseTarget(parts);
      const packs = existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
      let tools: never[] = [];
      const r = await runTrustCheck(target, { packs, onTools: (t) => { tools = t as never[]; } });
      const perTool = Object.fromEntries(o.rate.map((x) => { const [t, n] = x.split("="); return [t!, Number(n)]; }));
      const m = buildManifest({ publisher: { name: o.publisher, ...(o.domain ? { domain: o.domain } : {}) }, server: { name: String(r.target.serverInfo?.["name"] ?? "server"), version: String(r.target.serverInfo?.["version"] ?? ""), toolsFingerprint: r.target.toolsFingerprint },
        tools, rates: { perCall: Number(o.perCall), ...(o.rate.length ? { perTool } : {}) }, quality: { trustGrade: r.grade ?? null, readinessGrade: r.readiness?.grade ?? null, riskTier: r.riskTier?.tier } }, loadOrCreateKey(o.key));
      writeFileSync(o.out, JSON.stringify(m, null, 2) + "\n");
      process.stdout.write(`Manifest ${m.id} for ${sanitizeText(m.server.name, 80)}: intents ${m.intents.join(", ")}; trust ${r.grade ?? "-"}, readiness ${r.readiness?.grade ?? "-"}, risk ${r.riskTier?.tier ?? "-"}.\n`);
    });
  const catalog = program.command("catalog").description("A catalogue of signed manifests, searchable by intent");
  catalog.command("add").argument("<manifest>").option("--catalog <file>", "catalogue file", "saktum-catalog.json")
    .action((f: string, o: { catalog: string }) => {
      const m = JSON.parse(readFileSync(f, "utf8")) as Manifest;
      if (!verifyDocument(m as never).valid) throw new Error("The manifest's signature is not valid.");
      const c: Manifest[] = existsSync(o.catalog) ? JSON.parse(readFileSync(o.catalog, "utf8")) : [];
      writeFileSync(o.catalog, JSON.stringify([...c.filter((x) => x.server.name !== m.server.name || x.publisher.id !== m.publisher.id), m], null, 2) + "\n");
      process.stdout.write(`Added ${sanitizeText(m.server.name, 80)} by ${sanitizeText(m.publisher.name, 80)} to ${sanitizeText(o.catalog)}.\n`);
    });
  catalog.command("search").argument("<query...>").option("--catalog <file>", "catalogue file", "saktum-catalog.json").option("--max-risk <tier>", "only servers at or below this risk tier")
    .action((q: string[], o: { catalog: string; maxRisk?: string }) => {
      const res = searchCatalogue(JSON.parse(readFileSync(o.catalog, "utf8")) as Manifest[], q.join(" "), { maxRisk: o.maxRisk });
      for (const r of res.slice(0, 10)) process.stdout.write(`${String(r.score).padStart(3)}  ${sanitizeText(r.manifest.server.name, 40).padEnd(24)} ${sanitizeText(r.manifest.publisher.name, 40).padEnd(20)} trust ${r.manifest.quality?.trustGrade ?? "-"} \u00b7 risk ${r.manifest.quality?.riskTier ?? "-"} \u00b7 ${r.matched.join(", ")}\n`);
      if (!res.length) process.stdout.write("No match.\n");
    });
  const agreement = program.command("agreement").description("Agreements between providers and invokers (smart contracts as signed documents)");
  agreement.command("draft").description("As the provider, draft and sign an agreement from the default template")
    .requiredOption("--manifest <file>").requiredOption("--invoker-name <name>").requiredOption("--invoker <did>", "the invoker organisation's id").requiredOption("--purpose <text>")
    .option("--tools <list>", "comma-separated tools in scope").option("--tokens-per-month <n>").option("--term <text>", "a specific term (repeatable)", collect, [] as string[])
    .option("--valid-until <date>", "YYYY-MM-DD", new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10)).option("--key <path>", "the provider's key", "saktum-publisher-key.json").option("--out <file>", "agreement file", "saktum-agreement.json")
    .action((o: { manifest: string; invokerName: string; invoker: string; purpose: string; tools?: string; tokensPerMonth?: string; term: string[]; validUntil: string; key: string; out: string }) => {
      const a = draftAgreement({ manifest: JSON.parse(readFileSync(o.manifest, "utf8")), invoker: { id: o.invoker, name: o.invokerName }, purpose: o.purpose, tools: o.tools?.split(",").map((x) => x.trim()), tokensPerMonth: o.tokensPerMonth ? Number(o.tokensPerMonth) : undefined, specificTerms: o.term, validUntil: o.validUntil }, loadOrCreateKey(o.key));
      writeFileSync(o.out, JSON.stringify(a, null, 2) + "\n");
      process.stdout.write(`Drafted ${a.id} (${a.terms.length} default terms, ${a.specificTerms?.length ?? 0} specific), signed by the provider. The invoker accepts with: npx saktum agreement accept ${sanitizeText(o.out)} --key <invoker-key>\n`);
    });
  agreement.command("accept").argument("<agreement>").requiredOption("--key <path>", "the invoker's key")
    .action((f: string, o: { key: string }) => { const a = acceptAgreement(JSON.parse(readFileSync(f, "utf8")), loadOrCreateKey(o.key)); writeFileSync(f, JSON.stringify(a, null, 2) + "\n"); process.stdout.write(`Accepted ${a.id}: signed by both parties.\n`); });
  agreement.command("verify").argument("<agreement>")
    .action((f: string) => { const a = JSON.parse(readFileSync(f, "utf8")) as Agreement; const v = verifyAgreement(a); process.stdout.write(v.valid ? `\u2713 ${a.id}: ${sanitizeText(a.provider.name, 80)} and ${sanitizeText(a.invoker.name, 80)}, until ${a.validUntil}.\n` : `\u2717 ${v.reason}\n`); exitCode = v.valid ? 0 : 1; });
  const wallet = program.command("wallet").description("Prepaid credits for metered calls (bought outside Saktum; closed-loop: never moved to the provider or cashed out)");
  wallet.command("topup").requiredOption("--account <id>").option("--credits <n>", "prepaid credits to add").option("--tokens <n>", "same as --credits (earlier name)").option("--wallet <file>", "wallet file", "saktum-wallet.json")
    .action((o: { account: string; credits?: string; tokens?: string; wallet: string }) => { const n = Number(o.credits ?? o.tokens); if (!Number.isFinite(n) || n <= 0) throw new Error("--credits must be a positive number");
      process.stdout.write(`Balance of ${sanitizeText(o.account, 80)}: ${topUp(o.wallet, o.account, n)} credits.\n`); });
  wallet.command("balance").requiredOption("--account <id>").option("--wallet <file>", "wallet file", "saktum-wallet.json")
    .action((o: { account: string; wallet: string }) => { process.stdout.write(`${walletBalance(o.wallet, o.account)} credits\n`); });
  program.command("usage").description("A usage statement for an agreement, from the receipts (optionally signed)")
    .option("--agreement <file>", "the agreement (required)").argument("[receipts]").option("--key <path>", "sign the statement with this key").option("--out <file>")
    .action(async (f: string | undefined, o: { agreement?: string; key?: string; out?: string }) => {
      if (!o.agreement) throw new Error("--agreement <file> is required (or use: saktum usage check <statement> --receipts <log>)");
      const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const st = usageStatement(parseReceiptLog(readFileSync(f ?? join(homedir(), ".saktum", "receipts.jsonl"), "utf8")), JSON.parse(readFileSync(o.agreement!, "utf8")), o.key ? loadOrCreateKey(o.key) : undefined) as { lines: { tool: string; calls: number; tokens: number }[]; totalTokens: number };
      for (const l of st.lines) process.stdout.write(`${sanitizeText(l.tool, 60).padEnd(24)} ${String(l.calls).padStart(5)} calls ${String(l.tokens).padStart(7)} credits\n`);
      process.stdout.write(`Total: ${st.totalTokens} credits (the provider invoices from this statement, outside Saktum)\n`);
      if (o.out) writeFileSync(o.out, JSON.stringify(st, null, 2) + "\n");
    });
  program.command("kpi").description("KPIs over receipts: calls, outcomes, approvals, tokens, latency, by tool").argument("[receipts]")
    .option("--tool <name>").option("--agent <did>").option("--since <date>")
    .action(async (f: string | undefined, o: { tool?: string; agent?: string; since?: string }) => {
      const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const k = kpis(parseReceiptLog(readFileSync(f ?? join(homedir(), ".saktum", "receipts.jsonl"), "utf8")), o);
      process.stdout.write(`Calls ${k.calls} \u00b7 allowed ${k.allowed} \u00b7 blocked ${k.blocked} \u00b7 approved ${k.approvals} \u00b7 self-corrected ${k.selfCorrected} \u00b7 escalated ${k.escalations} \u00b7 tokens ${k.tokens} \u00b7 latency p50 ${k.latencyP50 ?? "-"} ms, p95 ${k.latencyP95 ?? "-"} ms\n`);
      process.stdout.write(`By outcome: ${k.byOutcome.map(([c, n]) => `${c} ${n}`).join(", ")}\nBy tool: ${k.byTool.map(([c, n]) => `${c} ${n}`).join(", ")}\n`);
    });
  program.command("bounty").description("Bounties (contract only for now)").command("validate").argument("<file>")
    .action((f: string) => { const ok = compileContract("bounty.schema.json")(JSON.parse(readFileSync(f, "utf8"))); process.stdout.write(ok ? "\u2713 Valid bounty document.\n" : "\u2717 Not a valid bounty document.\n"); exitCode = ok ? 0 : 1; });

  program.command("evidence")
    .description("Saktum's evidence mapped to the frameworks you're held to (supports evidence; never a compliance claim)")
    .option("--framework <id>", "all, eu-ai-act, nist-ai-rmf, iso-42001, iso-27001, soc2, owasp-llm, owasp-asi, dora-nis2, gdpr-dpdp, osfi-e23, korea-ai-basic, us-states", "all")
    .option("--grc <file>", "write evidence mapped to controls as CSV for GRC and audit tools (one row per control)")
    .option("--markdown", "print as Markdown tables", false)
    .option("--package <dir>", "write a complete evidence package to this folder (inventory, policy, receipts, crosswalk) with an index page")
    .option("--strict", "exit 1 if any required evidence is missing or does not verify (for CI)", false)
    .option("--receipts <files...>", "receipt logs to include in the package").option("--fleet <file>", "fleet inventory JSON").option("--agents-dir <dir>", "folder with agent mandates").option("--policy <file>", "policy file (and its signatures)")
    .action(async (o: { grc?: string; strict?: boolean; framework: string; markdown: boolean; package?: string; receipts?: string[]; fleet?: string; agentsDir?: string; policy?: string }) => {
      if (o.package) {
        const { mkdirSync: mk, copyFileSync: cp } = await import("node:fs"); const { join, basename } = await import("node:path");
        mk(o.package, { recursive: true }); const items: string[] = []; const failures: string[] = [];
        const md = crosswalk("all").map((f) => `## ${f.name}\n\n${f.note}\n\n| Ref | Obligation | Coverage | Evidence |\n| --- | --- | --- | --- |\n${f.items.map((i) => `| ${i.ref} | ${i.obligation} | ${i.coverage} | ${i.evidence} |`).join("\n")}`).join("\n\n");
        writeFileSync(join(o.package, "frameworks.md"), `# Evidence for frameworks\n\n${DISCLAIMER}\n\n${md}\n`); items.push("frameworks.md: evidence mapped to frameworks");
        if (o.receipts?.length) { const logs = o.receipts.map((f) => { const e = parseReceiptLog(readFileSync(f, "utf8")); return { name: basename(f), verified: verifyReceiptLog(e).ok, entries: e.map((x) => ({ at: x.receipt.issuedAt, agent: x.receipt.envelope.caller.agent?.slice(0, 24) ?? "", tool: x.receipt.envelope.tool, outcome: x.receipt.outcome, code: x.result.code ?? "", reason: String(x.receipt.reason ?? ""), tokens: x.result.metering?.tokens ?? 0 })) }; });
          writeFileSync(join(o.package, "receipts.html"), renderReceiptsView(logs)); for (const f of o.receipts) cp(f, join(o.package, basename(f)));
          items.push(`receipts.html: ${logs.reduce((n, l) => n + l.entries.length, 0)} receipts from ${logs.length} log(s), ${logs.filter((l) => l.verified).length} verified`);
          if (logs.some((l) => !l.verified)) failures.push("a receipt log does not verify"); }
        if (o.agentsDir) { const a = scanAgents([o.agentsDir]); writeFileSync(join(o.package, "agents.json"), JSON.stringify(a, null, 2)); const fails = a.filter((x) => gateAgent(x).length).length; items.push(`agents.json: ${a.length} agent(s); deployment gate ${fails ? `failed for ${fails}` : "passed"}`); if (fails) failures.push(`deployment gate failed for ${fails} agent(s)`); }
        if (o.fleet) { cp(o.fleet, join(o.package, "inventory.json")); items.push("inventory.json: MCP server inventory"); }
        if (o.policy) { cp(o.policy, join(o.package, basename(o.policy))); const sig = `${o.policy}.sig.json`; const v = verifyPolicy(readFileSync(o.policy, "utf8"), existsSync(sig) ? JSON.parse(readFileSync(sig, "utf8")) : []); if (existsSync(sig)) cp(sig, join(o.package, basename(sig)));
          items.push(`${basename(o.policy)}: ${v.ok ? `signed by ${v.signers.length} approver(s)` : `NOT approved (${v.reason})`}`); if (!v.ok) failures.push("the policy is not approved"); }
        const esc3 = (x: string) => x.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
        writeFileSync(join(o.package, "index.html"), `<!doctype html><meta charset="utf-8"><title>Evidence package</title><body style="font:15px system-ui;max-width:760px;margin:24px auto;padding:0 16px"><h1>Evidence package</h1><p>Generated ${new Date().toISOString()} by Saktum Check ${ENGINE_VERSION}.</p><ul>${items.map((i) => `<li>${esc3(i)}</li>`).join("")}</ul>${failures.length ? `<p><b>Not established:</b> ${esc3(failures.join("; "))}</p>` : ""}<h2>What this package proves</h2><p>That the listed receipts, policies and inventories are intact and were signed by the keys shown, and that the deployment gate and framework mapping were evaluated at the time below.</p><h2>What it does not prove</h2><p>Who controls those keys (pin trusted keys when verifying: an unpinned signature is INCOMPLETE evidence); that calls outside Saktum were governed; that a policy is correct; compliance with any framework (it supports evidence only).</p><h2>Verification context</h2><p>Generated ${new Date().toISOString()} by Saktum Check ${ENGINE_VERSION}. Re-verify with <code>saktum receipts verify &lt;log&gt; --trust trusted-keys.json</code>.</p><p style="color:#666">${esc3(DISCLAIMER)} Every receipt and signature can be verified independently (saktum receipts verify, or saktum.vercel.app/verify).</p></body>`);
        process.stdout.write(`Evidence package written to ${sanitizeText(o.package)}:\n${items.map((i) => `  ${i}`).join("\n")}\n${failures.length ? `Not established: ${failures.join("; ")}\n` : ""}`);
        if (o.strict && failures.length) exitCode = 1; return;
      }
      const fs2 = crosswalk(o.framework);
      if (o.grc && fs2.length) { const { grcCsv } = await import("@saktum/testkit-core"); writeFileSync(o.grc, grcCsv(fs2, { collectedAt: new Date().toISOString(), product: `Saktum ${ENGINE_VERSION}` }));
        process.stdout.write(`Wrote ${fs2.reduce((n, f) => n + f.items.length, 0)} control rows for ${fs2.length} framework(s) to ${sanitizeText(o.grc)}. Import it into your GRC tool as evidence mapping; it supports evidence, never a compliance claim.
`); return; }
      if (!fs2.length) throw new Error("Unknown framework. Use all, eu-ai-act, nist-ai-rmf, iso-42001, iso-27001, soc2, owasp-llm, owasp-asi, dora-nis2, gdpr-dpdp or osfi-e23.");
      const mark = { covered: "\u2713 covered", partial: "\u25D0 partly", gap: "\u2013 not covered" };
      for (const f of fs2) {
        const sm = coverageSummary(f);
        if (o.markdown) {
          process.stdout.write(`## ${f.name}\n\n${f.note}\n\n| Ref | Obligation | Coverage | Saktum evidence | Commands |\n| --- | --- | --- | --- | --- |\n`);
          for (const i of f.items) process.stdout.write(`| ${i.ref} | ${i.obligation} | ${mark[i.coverage]} | ${i.evidence} | ${i.commands.map((c) => "`" + c + "`").join(", ")} |\n`);
          process.stdout.write("\n");
        } else {
          process.stdout.write(`\n${f.name}: ${sm.covered} covered, ${sm.partial} partly, ${sm.gap} not covered\n  ${f.note}\n`);
          for (const i of f.items) process.stdout.write(`  ${mark[i.coverage].padEnd(15)} ${i.ref.padEnd(18)} ${i.obligation}\n${" ".repeat(36)}${i.evidence}${i.commands.length ? ` (${i.commands.join("; ")})` : ""}\n`);
        }
      }
      process.stdout.write(`\n${DISCLAIMER}\n`);
    });

  program.command("bridge")
    .description("Present a remote MCP server (Streamable HTTP) as a local one, so saktum proxy can govern it: saktum proxy ... -- saktum bridge https://host/mcp")
    .argument("<url>", "the remote server's URL")
    .option("--header <Name: value>", "HTTP header to send (repeatable; never logged). Prefer --header-env for secrets", collect, [] as string[])
    .option("--header-env <Name=VAR>", "HTTP header whose value comes from an environment variable, e.g. Authorization=MCP_TOKEN (keeps secrets out of the process list)", collect, [] as string[])
    .action(async (url: string, o: { header: string[]; headerEnv: string[] }) => {
      if (!/^https?:\/\//.test(url)) throw new Error("Give the remote server's http(s) URL.");
      const h = parseHeaders(o.header);
      for (const x of o.headerEnv) { const i = x.indexOf("="); const v = process.env[x.slice(i + 1)]; if (i < 1 || v === undefined) throw new Error(`--header-env ${x}: use Name=VAR with VAR set`); h[x.slice(0, i)] = v; }
      const { runBridge } = await import("./bridge.js");
      exitCode = await runBridge(url, h);
    });

  const approvals = program.command("approvals").description("Approvals of exactly one action, by link or passkey");
  approvals.command("list").option("--approvals <file>", "approvals file").option("--mandate <file>", "the agent's mandate (so requests needing two people stay listed until both approve)")
    .action((o: { approvals?: string; mandate?: string }) => {
    const p = listPending(o.approvals, o.mandate ? approvalsRequired(JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate) : 1);
    // v0.20.1: show exactly what each request would allow, and a plain reason (as in the console).
    const why = (r: string) => { const t = r.split(" [approval request")[0]!.replace(/^propose mandate: /, ""); return t.startsWith("ask your user to approve") ? "It changes data, so it needs your approval" : t; };
    for (const x of p) process.stdout.write(`${x.id}  ${sanitizeText(x.agent, 40)}  ${sanitizeText((x as { action?: string }).action ?? x.tool, 200)}\n    ${sanitizeText(why(x.reason), 160)}  (${x.at.slice(0, 16).replace("T", " ")})${x.approvals ? `  approved so far by ${x.approvedBy.map((n) => sanitizeText(n, 40)).join(", ")}` : ""}\n`);
    process.stdout.write(`${p.length} waiting.\n`);
  });
  approvals.command("serve").description("A local page where the mandate's owner approves exactly one pending action (optionally with a passkey)")
    .requiredOption("--mandate <file>").option("--key <spec>", "the owner's key (file, env:VAR, keychain:NAME or exec:PROGRAM)")
    .option("--approvals <file>", "approvals file shared with the proxy").option("--port <n>", "port", "8787").option("--host <host>", "interface (localhost is required for passkeys)", "localhost").option("--minutes <n>", "approval validity", "60")
    .option("--secret <spec>", "secret shared with the proxy (--approval-secret) for single-use, per-request links: env:VAR")
    .option("--passkey", "require a passkey (Face ID, Touch ID, Windows Hello or a security key) for every approval", false)
    .option("--passkeys <file>", "registered passkeys", "saktum-passkeys.json")
    .action(async (o: { mandate: string; key?: string; approvals?: string; port: string; host: string; minutes: string; secret?: string; passkey: boolean; passkeys: string }) => {
      const http = await import("node:http"); const { randomBytes, createHmac } = await import("node:crypto");
      const m = JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate; const key = loadOrCreateKey(o.key); const token = randomBytes(16).toString("hex");
      if (key.kid !== m.owner.id) throw new Error("This key is not the mandate owner's key.");
      const secret = o.secret ? secretFrom(o.secret) : "";
      const origin = `http://${o.host}:${o.port}`, rpId = o.host;
      const nonces = new Map<string, string>();
      type PK = { credentialId: string; jwk: Record<string, unknown>; binding: unknown };
      const pks = (): PK[] => existsSync(o.passkeys) ? JSON.parse(readFileSync(o.passkeys, "utf8")) : [];
      const esc2 = (x: unknown) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
      const js = `const b=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)),u=a=>btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');`;
      const pageOf = (body: string) => `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Saktum approvals</title><body style="font:15px system-ui;max-width:760px;margin:24px auto;padding:0 16px"><h1>Approvals for ${esc2(m.agent.name)}</h1>${body}<script>${js}</script></body>`;
      const okToken = (u: URL, id?: string) => u.searchParams.get("token") === token || (Boolean(secret) && Boolean(id) && u.searchParams.get("t") === createHmac("sha256", secret).update(id!).digest("hex").slice(0, 32));
      const item = (x: { id: string; tool: string; reason: string; at: string }, q: string) => { const n = randomBytes(12).toString("hex"); nonces.set(x.id, n); const ch = `${x.id}:${n}`;
        return `<form data-id="${esc2(x.id)}" data-ch="${esc2(ch)}" method="post" action="/approve?${q}" style="border:1px solid #ddd;border-radius:12px;padding:12px;margin:10px 0"><b>${esc2(x.tool)}</b> <code>${esc2(x.id)}</code><p>${esc2(x.reason)}</p><small>${esc2(x.at)}</small><input type="hidden" name="id" value="${esc2(x.id)}"><p><button type="submit">Approve exactly this action, once${o.passkey ? " (with your passkey)" : ""}</button></p></form>`; };
      const pkScript = o.passkey ? `<script>document.querySelectorAll('form[data-ch]').forEach(f=>f.addEventListener('submit',async e=>{e.preventDefault();const ids=${JSON.stringify(pks().map((p) => p.credentialId))};const c=await navigator.credentials.get({publicKey:{challenge:new TextEncoder().encode(f.dataset.ch),rpId:${JSON.stringify(rpId)},allowCredentials:ids.map(i=>({type:'public-key',id:b(i)})),userVerification:'required'}});const r=c.response;const res=await fetch(f.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:f.dataset.id,credentialId:u(c.rawId),authenticatorData:u(r.authenticatorData),clientDataJSON:u(r.clientDataJSON),signature:u(r.signature)})});document.body.insertAdjacentHTML('beforeend',await res.text());}));</script>` : "";
      const server = http.createServer((req, res) => {
        const u = new URL(req.url ?? "/", origin);
        const send = (code: number, html: string) => { res.writeHead(code, { "Content-Type": "text/html", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'" }); res.end(html); };
        if (u.pathname === "/passkey/register") {
          if (u.searchParams.get("token") !== token) return send(403, "Forbidden");
          if (req.method === "GET") { const ch = randomBytes(16).toString("hex"); nonces.set("register", ch);
            return send(200, pageOf(`<p>Register a passkey for approving ${esc2(m.agent.name)}'s actions.</p><button id="r">Register a passkey</button><p id="o"></p><script>document.getElementById('r').onclick=async()=>{const c=await navigator.credentials.create({publicKey:{challenge:new TextEncoder().encode(${JSON.stringify(ch)}),rp:{name:'Saktum approvals',id:${JSON.stringify(rpId)}},user:{id:new TextEncoder().encode(${JSON.stringify(m.owner.id.slice(-32))}),name:${JSON.stringify(m.owner.name ?? "owner")},displayName:${JSON.stringify(m.owner.name ?? "owner")}},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-8}],authenticatorSelection:{userVerification:'required'},attestation:'none'}});const res=await fetch(location.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attestationObject:u(c.response.attestationObject),clientDataJSON:u(c.response.clientDataJSON)})});document.getElementById('o').textContent=await res.text();};</script>`)); }
          let b = ""; req.on("data", (c) => { b += c; if (b.length > 20000) req.destroy(); });
          req.on("end", () => { try { const r = verifyPasskeyRegistration(JSON.parse(b), { challenge: nonces.get("register") ?? "", origin, rpId });
            writeFileSync(o.passkeys, JSON.stringify([...pks(), { ...r, binding: signDocument({ credentialId: r.credentialId, owner: m.owner.id, at: new Date().toISOString() }, key) }], null, 2)); nonces.delete("register");
            res.writeHead(200); res.end("Passkey registered. Restart approvals serve to use it."); } catch (e) { res.writeHead(400); res.end(`Registration failed: ${(e as Error).message}`); } });
          return;
        }
        if (req.method === "POST" && u.pathname === "/approve") {
          let b = ""; req.on("data", (c) => { b += c; if (b.length > 20000) req.destroy(); });
          req.on("end", () => {
            let id = "", assertion: { credentialId?: string; authenticatorData?: string; clientDataJSON?: string; signature?: string } = {};
            try { if ((req.headers["content-type"] ?? "").includes("json")) { const j = JSON.parse(b); id = j.id; assertion = j; } else id = new URLSearchParams(b).get("id") ?? ""; } catch { /* invalid */ }
            if (!okToken(u, id)) return send(403, "Forbidden");
            if (!listPending(o.approvals).some((p) => p.id === id)) return send(400, `<p>No pending request ${esc2(id)}.</p>`);
            if (o.passkey) { const pk = pks().find((p) => p.credentialId === assertion.credentialId && verifyDocument(p.binding as never).kid === m.owner.id);
              let ok = false; try { ok = Boolean(pk) && verifyPasskeyAssertion(assertion as never, pk!.jwk as never, { challenge: `${id}:${nonces.get(id) ?? ""}`, origin, rpId }); } catch { ok = false; }
              if (!ok) return send(403, "<p>\u2717 Passkey check failed. Nothing was approved.</p>"); nonces.delete(id); }
            approveAction(m, id, key, Number(o.minutes), o.approvals);
            send(200, `<p>\u2713 Approved <code>${esc2(id)}</code>, once, for ${esc2(o.minutes)} minutes${o.passkey ? ", confirmed with your passkey" : ""}. The agent can retry exactly that action.</p>`);
          });
          return;
        }
        const only = u.searchParams.get("id") ?? undefined;
        if (!okToken(u, only)) return send(403, "Forbidden");
        const q = u.searchParams.get("token") ? `token=${token}` : `t=${u.searchParams.get("t")}`;
        const p = listPending(o.approvals).filter((x) => !only || x.id === only);
        send(200, pageOf((o.passkey && !pks().length ? `<p>No passkey registered yet: <a href="/passkey/register?token=${token}">register one</a> (owner only).</p>` : "") + (p.length ? p.map((x) => item(x, q)).join("") : "<p>Nothing is waiting for approval.</p>") + pkScript));
      });
      server.listen(Number(o.port), o.host, () => process.stdout.write(`Approvals page (owner): ${origin}/?token=${token}\n${secret ? "Per-request links: give the proxy the same --approval-secret and --approval-url " + origin + "\n" : ""}${o.passkey ? `Passkeys: register at ${origin}/passkey/register?token=${token}\n` : ""}Ctrl+C to stop.\n`));
      await new Promise(() => undefined);
    });

  program.command("agents").description("Agent inventory and the deployment gate").command("scan")
    .argument("[dirs...]", "folders to search for agent mandates (default: this folder and ~/.saktum)")
    .option("--out <file>", "write the inventory as JSON (for saktum assess --agents)")
    .option("--gate", "deployment gate: exit 1 if any agent lacks an accountable owner, an operator, a valid mandate or tier-appropriate approvals", false)
    .action(async (dirs: string[], o: { out?: string; gate: boolean }) => {
      const { homedir } = await import("node:os"); const { join } = await import("node:path");
      const a = scanAgents(dirs.length ? dirs : [".", join(homedir(), ".saktum")]);
      for (const x of a) process.stdout.write(`${x.revoked ? "\u26d4" : x.valid ? "\u2713" : "\u2717"} ${sanitizeText(x.name, 40).padEnd(26)} owner ${sanitizeText(x.owner, 30).padEnd(16)} ${x.operator ? "operator " + sanitizeText(x.operator, 30) : "no operator"} \u00b7 ${x.autonomy} \u00b7 ${x.riskTier} \u00b7 ${x.maturity}\n`);
      process.stdout.write(`${a.length} agent(s); ${a.filter((x) => !x.operator).length} without an operator countersignature; ${a.filter((x) => x.revoked).length} revoked.\n`);
      if (o.out) writeFileSync(o.out, JSON.stringify(a, null, 2) + "\n");
      if (o.gate) { const fails = a.map((x) => ({ x, why: gateAgent(x) })).filter((f) => f.why.length);
        for (const f of fails) process.stdout.write(`\u2717 gate: ${sanitizeText(f.x.name, 40)}: ${f.why.join("; ")}\n`);
        process.stdout.write(fails.length ? `Deployment gate failed for ${fails.length} agent(s).\n` : "\u2713 Deployment gate passed: every agent has an accountable owner, an operator, a valid mandate and tier-appropriate controls.\n");
        exitCode = fails.length ? 1 : 0; }
    });

  const ledger2 = program.commands.find((c) => c.name() === "ledger")!;
  ledger2.command("rotate").description("Record a key rotation: signed by the old key, with proof of possession of the new key")
    .requiredOption("--old-key <spec>").requiredOption("--new-key <spec>").option("--out <file>", "statement file", "saktum-rotation.json")
    .action((o: { oldKey: string; newKey: string; out: string }) => { const ok = loadOrCreateKey(o.oldKey), nk = loadOrCreateKey(o.newKey);
      const st = signDocument({ statementFormat: "0.1", type: "key-rotation", oldKey: ok.kid, newKey: nk.kid, newKeyProof: signDocument({ rotates: ok.kid, at: new Date().toISOString() }, nk), at: new Date().toISOString() }, ok);
      writeFileSync(o.out, JSON.stringify(st, null, 2) + "\n"); process.stdout.write(`Rotation statement written to ${sanitizeText(o.out)}. Publish it to the ledger like an attestation (saktum ledger append, or the attest issue).\n`); });
  ledger2.command("revoke-entry").description("Revoke one of your attestations (by its result digest) or your key, as a ledger statement")
    .requiredOption("--key <spec>").requiredOption("--target <digest-or-did>").option("--reason <text>").option("--out <file>", "statement file", "saktum-revocation.json")
    .action((o: { key: string; target: string; reason?: string; out: string }) => { const k = loadOrCreateKey(o.key);
      writeFileSync(o.out, JSON.stringify(signDocument({ statementFormat: "0.1", type: "revocation", target: o.target, ...(o.reason ? { reason: o.reason } : {}), at: new Date().toISOString() }, k), null, 2) + "\n");
      process.stdout.write(`Revocation statement written to ${sanitizeText(o.out)}.\n`); });
  ledger2.command("checkpoint").description("Sign a checkpoint of the ledger's current head").argument("[source]", "ledger file or URL", DEFAULT_LEDGER_URL)
    .option("--key <spec>").option("--out <file>", "checkpoint file", "ledger-checkpoint.json")
    .action(async (src: string, o: { key?: string; out: string }) => { const e = parseLedger(await readLedgerText(src)); const cp = makeCheckpoint(e, loadOrCreateKey(o.key), "saktum-ledger"); writeFileSync(o.out, JSON.stringify(cp, null, 2) + "\n"); process.stdout.write(`Checkpoint at entry ${cp.seq} written to ${sanitizeText(o.out)}.\n`); });
  ledger2.command("witness").description("Independently check the ledger against a checkpoint and add your witness signature")
    .argument("<checkpoint>").option("--ledger <source>", "ledger file or URL", DEFAULT_LEDGER_URL).option("--key <spec>")
    .action(async (f: string, o: { ledger: string; key?: string }) => { const cp = JSON.parse(readFileSync(f, "utf8")) as Checkpoint; const e = parseLedger(await readLedgerText(o.ledger));
      if (!verifyLedger(e).ok) throw new Error("The ledger does not verify."); const w = witnessCheckpoint(cp, e, loadOrCreateKey(o.key)); writeFileSync(f, JSON.stringify(w, null, 2) + "\n");
      process.stdout.write(`Witnessed. Valid witnesses: ${validWitnesses(w).length}.\n`); });
  ledger2.command("check").description("Check a ledger or receipt log against a checkpoint (detects deletion and rewriting)")
    .argument("<checkpoint>").option("--ledger <source>").option("--receipts <file>")
    .action(async (f: string, o: { ledger?: string; receipts?: string }) => { const cp = JSON.parse(readFileSync(f, "utf8")) as Checkpoint;
      const e = o.receipts ? parseReceiptLog(readFileSync(o.receipts, "utf8")) : parseLedger(await readLedgerText(o.ledger ?? DEFAULT_LEDGER_URL));
      const r = verifyAgainstCheckpoint(e as never, cp); process.stdout.write(r.ok ? `\u2713 Consistent with the checkpoint at ${cp.seq} (${validWitnesses(cp).length} witness signature(s)).\n` : `\u2717 ${r.reason}\n`); exitCode = r.ok ? 0 : 1; });
  org.command("verify-domain").description("Verify that an organisation controls its domain (DNS TXT _saktum.<domain> or https://<domain>/.well-known/saktum.json)")
    .argument("<credential>", "the organisation's credential")
    .action(async (f: string) => { const c = JSON.parse(readFileSync(f, "utf8")) as Credential; const d = c.issuer.domain;
      if (!d) throw new Error("This credential names no domain (org init --domain).");
      const r = await verifyDomain(d, c.subject.id);
      process.stdout.write(r.verified ? `\u2713 ${d} is verified for ${sanitizeText(c.subject.name, 80)} (${r.method}).\n` : `\u2717 Not verified. Add a DNS TXT record:\n  _saktum.${d}  "saktum-did=${c.subject.id}"\nor publish https://${d}/.well-known/saktum.json containing {"did":"${c.subject.id}"}.\n`);
      exitCode = r.verified ? 0 : 1; });
  wallet.command("verify").option("--wallet <file>", "wallet file", "saktum-wallet.json")
    .action((o: { wallet: string }) => { const r = verifyWallet(o.wallet); process.stdout.write(r.ok ? "\u2713 Wallet entries intact (chained and, where signed, signatures valid).\n" : `\u2717 ${r.errors.join("; ")}\n`); exitCode = r.ok ? 0 : 1; });
  program.command("self-verify").description("Check that the saktum you are running matches the published, signed release")
    .action(async () => { const { createHash } = await import("node:crypto"); const self = process.argv[1]!;
      const mine = createHash("sha256").update(readFileSync(self)).digest("hex");
      let published = ""; try { const r = await fetch(`https://github.com/soodhere/saktum-check/releases/download/v${ENGINE_VERSION}/saktum.mjs.sha256`); if (r.ok) published = (await r.text()).trim().split(/\s+/)[0] ?? ""; } catch { /* offline */ }
      process.stdout.write(`This copy (${sanitizeText(self, 120)}): sha256 ${mine}\nPublished v${ENGINE_VERSION}: ${published || "(not reachable)"}\n${published ? (published === mine ? "\u2713 Matches the published release.\n" : "\u2717 Does not match the published bundle (npm installs add a wrapper; compare the release asset saktum.mjs).\n") : ""}Signature: cosign verify-blob --bundle saktum.mjs.sigstore.json --certificate-identity-regexp "https://github.com/soodhere/saktum-check/" --certificate-oidc-issuer https://token.actions.githubusercontent.com saktum.mjs\nnpm provenance: npm audit signatures\n`); });

  const pol = program.command("policy").description("Signed, change-controlled policies");
  pol.command("sign").argument("<file>", "policy file").option("--key <spec>", "approver's key")
    .action((f: string, o: { key?: string }) => { const sig = `${f}.sig.json`; const k = loadOrCreateKey(o.key);
      const list = existsSync(sig) ? (JSON.parse(readFileSync(sig, "utf8")) as unknown[]) : []; list.push(signPolicy(readFileSync(f, "utf8"), k));
      writeFileSync(sig, JSON.stringify(list, null, 2) + "\n"); process.stdout.write(`Signed ${sanitizeText(f)} as ${k.kid.slice(0, 24)}...; ${list.length} signature(s) in ${sanitizeText(sig)}.\n`); });
  pol.command("verify").argument("<file>").option("--approvers <dids>", "comma-separated approver did:keys").option("--min <n>", "signatures required", "1")
    .action((f: string, o: { approvers?: string; min: string }) => { const sig = `${f}.sig.json`;
      const v = verifyPolicy(readFileSync(f, "utf8"), existsSync(sig) ? JSON.parse(readFileSync(sig, "utf8")) : [], { approvers: o.approvers?.split(",").map((x) => x.trim()).filter(Boolean), min: Number(o.min) });
      process.stdout.write(v.ok ? `\u2713 Policy approved by ${v.signers.length} approver(s).\n` : `\u2717 ${v.reason}\n`); exitCode = v.ok ? 0 : 1; });

  program.command("verify-doc").description("Check any signed Saktum document (mandate, credential, approval, policy signature, passport data) with honest outcomes")
    .argument("<file>").option("--trust <file>", "trusted keys (JSON: { \"keys\": [...] })")
    .action((f: string, o: { trust?: string }) => { let doc: unknown; try { doc = JSON.parse(readFileSync(f, "utf8")); } catch { process.stdout.write("Outcome: UNVERIFIABLE: not a JSON document.\n"); exitCode = OUTCOME_EXIT.UNVERIFIABLE; return; }
      const r = verifyDocWithTrust(doc, o.trust ? (JSON.parse(readFileSync(o.trust, "utf8")) as Trust) : undefined);
      process.stdout.write(`Outcome: ${r.outcome}: ${OUTCOME_MEANING[r.outcome]}.${r.signers[0] ? ` Signer: ${r.signers[0]}` : ""}\n`); exitCode = OUTCOME_EXIT[r.outcome]; });

  program.command("reference").description("Print a machine-readable reference of every command and option (for coding agents)")
    .action(async () => { const walk = (c: Command): unknown => ({ name: c.name(), description: c.description(), arguments: c.registeredArguments.map((a) => ({ name: a.name(), required: a.required })),
        options: c.options.map((o) => ({ flags: o.flags, description: o.description })), commands: c.commands.map(walk) });
      // Wait until the output is flushed: on macOS, pipe writes are asynchronous and a large document can be cut off
      // at 8 KB if the process exits first.
      const text = JSON.stringify({ tool: "saktum", version: ENGINE_VERSION, outcomes: OUTCOME_MEANING, commands: program.commands.map(walk) }, null, 2) + "\n";
      await new Promise<void>((done) => process.stdout.write(text, () => done())); });

  const mem = program.command("memory").description("Memory governance: a signed snapshot of an agent's memory, and drift checks");
  mem.command("snapshot").argument("<path>", "the agent's memory: a folder or a JSON key-value file").option("--key <spec>", "approver's key").option("--ttl <seconds>", "how long the approval lasts", "604800")
    .option("--policy <p>", "deny-on-drift or alert-on-drift", "deny-on-drift").option("--out <file>", "write here", "memory-snapshot.json")
    .action((p: string, o: { key?: string; ttl: string; policy: string; out: string }) => { const s = memorySnapshot(p, loadOrCreateKey(o.key), { ttlSeconds: Number(o.ttl), policy: o.policy as "deny-on-drift" });
      writeFileSync(o.out, JSON.stringify(s, null, 2) + "\n"); process.stdout.write(`Snapshot of ${Object.keys(s.items).length} item(s) signed (${s.snapshotHash.slice(0, 20)}...), ${s.policy}, expires ${s.expires}. Written to ${sanitizeText(o.out)}.\n`); });
  mem.command("check").argument("<path>").requiredOption("--snapshot <file>")
    .action((p: string, o: { snapshot: string }) => { const r = memoryDrift(p, JSON.parse(readFileSync(o.snapshot, "utf8")));
      process.stdout.write(!r.valid ? "\u2717 The snapshot's signature is not valid.\n" : r.expired ? "\u2717 The snapshot has expired; re-approve the memory.\n" : r.drift ? `\u2717 Memory drifted: ${r.changed.join(", ")}\n` : "\u2713 Memory matches its approved snapshot.\n");
      exitCode = r.valid && !r.expired && !r.drift ? 0 : 1; });
  program.command("ingest").description("Import decisions recorded by another system (Microsoft AGT audit logs, OpenTelemetry) as signed, imported receipts")
    .argument("<file>").requiredOption("--from <format>", "agt or otel").option("--key <spec>", "your key").option("--out <file>", "receipt log to write", "imported-receipts.jsonl")
    .action(async (f: string, o: { from: string; key?: string; out: string }) => { const { signReceipt: sr, chainEntry: ce } = await import("@saktum/testkit-core"); const { randomUUID } = await import("node:crypto");
      const k = loadOrCreateKey(o.key); const ds = importDecisions(readFileSync(f, "utf8"), o.from === "otel" ? "otel" : "agt"); let prev: { seq: number; entryHash: string } | undefined; const lines: string[] = [];
      for (const d of ds) { const r = sr({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "mcp", operation: "imported", tool: d.tool, caller: d.agent ? { agent: d.agent } : {},
          target: { service: d.source }, argumentsHash: d.originalDigest, timestamp: d.at }, outcome: d.outcome, reason: `imported from ${d.source}: ${d.reason}`.slice(0, 300), issuedAt: new Date().toISOString() }, k);
        const e = ce(prev, r, { status: d.outcome === "allow" ? "ok" : d.outcome === "deny" ? "blocked" : "error", code: "imported" } as never); lines.push(JSON.stringify(e)); prev = e; }
      writeFileSync(o.out, lines.join("\n") + (lines.length ? "\n" : ""));
      process.stdout.write(`Imported ${ds.length} decision(s) from ${o.from} into ${sanitizeText(o.out)}, signed as imported: Saktum attests it received them unchanged, not that it made them.\n`); });
  program.command("console").description("Local web console: receipts, outcomes, KPIs, trust score, pending approvals (approve in one click)")
    .option("--receipts <files...>", "receipt logs", [".saktum/receipts.jsonl"]).option("--approvals <file>", "approvals file (repeatable: one inbox across agents)", collect, [] as string[]).option("--mandate <file>", "mandate for the approvals file at the same position (repeatable)", collect, [] as string[])
    .option("--no-token", "serve without an access token (not recommended on shared machines)")
    .option("--key <spec>", "the owner's or a named approver's key (to approve)").option("--trust <file>", "trusted keys").option("--port <n>", "port", "4317")
    .action(async (o: { receipts: string[]; approvals: string[]; mandate: string[]; key?: string; trust?: string; port: string; token: boolean }) => { const { startConsole } = await import("./console.js"); const { randomBytes } = await import("node:crypto");
      const token = o.token === false ? undefined : randomBytes(18).toString("base64url");
      await startConsole({ receipts: o.receipts, approvals: o.approvals, mandate: o.mandate.map((f) => JSON.parse(readFileSync(f, "utf8"))), key: o.key ? loadOrCreateKey(o.key) : undefined, trust: o.trust ? JSON.parse(readFileSync(o.trust, "utf8")) : undefined, port: Number(o.port), token });
      process.stdout.write(`Saktum console: http://127.0.0.1:${o.port}/${token ? `?token=${token}` : ""} (local only; the link includes an access token). Press Ctrl+C to stop.\n`); await new Promise(() => undefined); });
  program.command("a2a-proxy").description("Govern agent-to-agent (A2A) calls to a peer: method allow-list, secret guard, signed receipts")
    .requiredOption("--upstream <url>", "the peer agent's A2A endpoint").option("--allow-method <m...>", "allowed A2A methods (A2A 1.0 and 0.3 names; * for all)", ["SendMessage", "GetTask", "message/send", "tasks/get"]).option("--port <n>", "local port", "4318")
    .option("--agent-key <spec>", "signing key").option("--receipts <file>", "receipt log", "a2a-receipts.jsonl")
    .option("--require-signed <dids...>", "only accept calls signed by these agent keys (fresh, body-bound, not replayed)").option("--sign-outbound", "sign forwarded requests with this proxy's key, so the peer can verify us", false)
    .option("--verify-card <mode>", "check the peer's agent card first (v0.24): warn (record the result in every receipt) or deny (refuse calls if the card has a high finding)")
    .option("--card <url|file>", "where the peer's agent card is (default: the upstream's /.well-known/agent-card.json)")
    .option("--public-url <url>", "the address callers use to reach this proxy, written into the agent card it serves (default: http://127.0.0.1:<port>)")
    .action(async (o: { upstream: string; allowMethod: string[]; port: string; agentKey?: string; receipts: string; requireSigned?: string[]; signOutbound: boolean; verifyCard?: string; card?: string; publicUrl?: string }) => { const { a2aProxy } = await import("./a2a.js"); const k = loadOrCreateKey(o.agentKey);
      let card: { mode: "warn" | "deny"; passes: boolean; summary: string } | undefined;
      if (o.verifyCard) {
        if (o.verifyCard !== "warn" && o.verifyCard !== "deny") { process.stderr.write("--verify-card must be warn or deny.\n"); exitCode = 2; return; }
        const { checkCardTarget } = await import("./v024cmd.js"); const { cardPasses } = await import("@saktum/testkit-core");
        const r = await checkCardTarget(o.card ?? new URL(o.upstream).origin);
        card = "error" in r ? { mode: o.verifyCard, passes: false, summary: `agent card unreadable (${r.error})` }
          : { mode: o.verifyCard, passes: cardPasses(r), summary: `agent card ${r.grade}${r.findings.filter((f) => f.severity === "high").map((f) => `; ${f.title}`).join("")}` };
        process.stdout.write(`Peer agent card: ${card.summary}${card.passes ? "" : o.verifyCard === "deny" ? " (calls will be refused)" : " (calls allowed; recorded in every receipt)"}.\n`);
      }
      await a2aProxy({ upstream: o.upstream, port: Number(o.port), ...(o.publicUrl ? { publicUrl: o.publicUrl } : {}), allowMethods: o.allowMethod, key: k, agent: k.kid, receipts: o.receipts, requireSigned: o.requireSigned, signOutbound: o.signOutbound, ...(card ? { card } : {}) });
      process.stdout.write(`A2A proxy on http://127.0.0.1:${o.port} -> ${sanitizeText(o.upstream)}; allowed: ${o.allowMethod.join(", ")}.\n`); await new Promise(() => undefined); });

  program.command("setup").description("Govern an MCP server your client already uses, in one guided step: keys, a mandate from what the tools do, and the client rewired through Saktum")
    .option("--config <file>", "client configuration file (repeatable); default: the known locations", collect, [] as string[])
    .option("--server <name>", "the server to govern").option("--agent-name <name>", "a name for the agent").option("--owner-name <name>", "your name or team, shown in receipts")
    .option("--approval <mode>", "changes (anything that changes data waits for approval) or none").option("--dir <dir>", "where to keep keys, mandate and receipts")
    .option("--yes", "don't ask; use the defaults", false).option("--dry-run", "show what would change without changing anything", false).option("--undo <file>", "restore a client configuration from Saktum's backup")
    .action(async (o: { config: string[]; server?: string; agentName?: string; ownerName?: string; approval?: string; dir?: string; yes: boolean; dryRun: boolean; undo?: string }) => {
      const { runSetup, undoSetup } = await import("./setup.js"); const out = (t: string) => process.stdout.write(t);
      if (o.undo) { exitCode = undoSetup(o.undo, { ask: async () => "", out }); return; }
      const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
      try { exitCode = await runSetup({ ...o, approval: o.approval as "changes" | "none" | undefined, launcher: process.env.SAKTUM_SETUP_LAUNCHER ? JSON.parse(process.env.SAKTUM_SETUP_LAUNCHER) : undefined }, { ask: (q) => rl.question(q), out }); } finally { rl.close(); } });

  const gw = program.command("gateway").description("Self-hosted gateway: one governed HTTP endpoint for many agents and MCP servers");
  gw.command("add-agent").description("Register an agent with the gateway and print its token (shown once; only a hash is stored)")
    .requiredOption("--config <file>", "gateway configuration (created if missing)").requiredOption("--name <name>", "agent name")
    .requiredOption("--mandate <file>", "the agent's signed mandate").requiredOption("--agent-key <file>", "the agent's key")
    .action(async (o: { config: string; name: string; mandate: string; agentKey: string }) => { const { addGatewayAgent } = await import("./gateway.js");
      const t = addGatewayAgent(o.config, { name: o.name, mandate: o.mandate, agentKey: o.agentKey });
      process.stdout.write(`Agent ${sanitizeText(o.name)} registered. Its token (shown once; store it like a password):\n  ${t}\nIn the agent's MCP client, use the URL http://<gateway>/mcp/<server> with the header Authorization: Bearer <token>.\n`); });
  gw.command("serve").description("Run the gateway").requiredOption("--config <file>", "gateway configuration").option("--port <n>", "port", "4320").option("--host <host>", "address to listen on", "127.0.0.1")
    .action(async (o: { config: string; port: string; host: string }) => { const { startGateway } = await import("./gateway.js");
      await startGateway(o.config, { port: Number(o.port), host: o.host });
      process.stdout.write(`Saktum gateway on http://${o.host}:${o.port}/mcp/<server> (health: /health). Every call is governed and receipted per agent. Ctrl+C to stop.\n`); await new Promise(() => undefined); });

  const { registerV021 } = await import("./v021cmd.js");
  registerV021(program, { setExit: (n) => { exitCode = n; }, listTarget: listTarget as never });
  const { registerV022 } = await import("./v022cmd.js");
  registerV022(program, { setExit: (n) => { exitCode = n; } });
  const { registerV023 } = await import("./v023cmd.js");
  registerV023(program, { setExit: (n) => { exitCode = n; } });
  const { registerV024 } = await import("./v024cmd.js");
  registerV024(program, { setExit: (n) => { exitCode = n; } });
  const { registerV025 } = await import("./v025cmd.js");
  registerV025(program, { setExit: (n) => { exitCode = n; } });
  const { registerV027 } = await import("./v027cmd.js");
  registerV027(program, { setExit: (n) => { exitCode = n; }, bundledPacks });
  const { registerV028 } = await import("./v028cmd.js");
  registerV028(program, { setExit: (n) => { exitCode = n; } });
  const { registerUi } = await import("./ui.js");
  registerUi(program, { setExit: (n) => { exitCode = n; } });

  const pol2 = program.commands.find((c) => c.name() === "policy")!;
  pol2.command("simulate").description("Replay past receipts against a proposed mandate (and Cedar policies): see what would be blocked, need approval, or newly be allowed")
    .requiredOption("--receipts <file>", "receipt log").requiredOption("--mandate <file>", "the proposed mandate").option("--cedar <file>", "proposed Cedar policies")
    .action((o: { receipts: string; mandate: string; cedar?: string }) => { const r = simulatePolicy(parseReceiptLog(readFileSync(o.receipts, "utf8")), JSON.parse(readFileSync(o.mandate, "utf8")), o.cedar ? parseCedar(readFileSync(o.cedar, "utf8")) : undefined);
      const list = (xs: { seq: number; tool: string; why: string }[]) => xs.slice(0, 10).map((x) => `    #${x.seq} ${x.tool}: ${x.why}`).join("\n");
      process.stdout.write(`Replayed ${r.total} calls: ${r.unchanged} unchanged.\n  Newly blocked: ${r.newlyBlocked.length}\n${list(r.newlyBlocked)}${r.newlyBlocked.length ? "\n" : ""}  Newly need approval: ${r.newlyNeedApproval.length}\n${list(r.newlyNeedApproval)}${r.newlyNeedApproval.length ? "\n" : ""}  Newly allowed: ${r.newlyAllowed.length}\n${list(r.newlyAllowed)}${r.newlyAllowed.length ? "\n" : ""}Note: ${r.limits}\n`); });
  pol2.command("learn").description("Least privilege from real usage: sign a tightened mandate that allows only the tools the agent actually used")
    .requiredOption("--receipts <file>", "receipt log (observe mode works well)").requiredOption("--mandate <file>", "the current mandate").requiredOption("--key <spec>", "the owner's key (signs the new mandate)")
    .option("--out <file>", "write here", "agent-mandate.learned.json")
    .action(async (o: { receipts: string; mandate: string; key: string; out: string }) => { const { createMandate: cm } = await import("@saktum/testkit-core");
      const cur = JSON.parse(readFileSync(o.mandate, "utf8")) as Mandate; const l = learnTools(parseReceiptLog(readFileSync(o.receipts, "utf8")));
      if (!l.tools.length) { process.stdout.write("No allowed or observed calls in these receipts; nothing to learn from yet.\n"); exitCode = 1; return; }
      const k = loadOrCreateKey(o.key); if (k.kid !== cur.owner.id) { process.stdout.write("Only the mandate's owner can sign the tightened mandate.\n"); exitCode = 1; return; }
      const next = cm({ agentId: cur.agent.id, agentName: cur.agent.name, ownerName: cur.owner.name, purpose: cur.purpose, servers: cur.allow.servers, tools: l.tools, destructive: cur.allow.destructive && !l.onlyReads, expires: cur.expires, autonomy: cur.autonomy, constraints: cur.constraints, limits: cur.limits, approveAbove: cur.approveAbove } as never, k);
      writeFileSync(o.out, JSON.stringify(next, null, 2) + "\n");
      const removed = (cur.allow.tools ?? []).filter((t) => !l.tools.includes(t));
      process.stdout.write(`Learned from ${Object.values(l.usage).reduce((n, u) => n + u.calls, 0)} calls: ${l.tools.length} tool(s) used (${l.tools.join(", ")}).\n${cur.allow.tools?.length ? `Removed ${removed.length} unused tool(s)${removed.length ? `: ${removed.join(", ")}` : ""}.` : "The current mandate allowed any tool; the new one allows only these."}${l.onlyReads && cur.allow.destructive ? " Destructive actions turned off (only reads were used)." : ""}\nSigned tightened mandate: ${sanitizeText(o.out)}. Preview its effect with saktum policy simulate.\n`); });

  program.command("draft").passThroughOptions().description("Draft governance for a server from what its tools declare and do: evidence, suggested autonomy, and blanks for your decisions")
    .argument("<target...>", "the server: a command, or a URL")
    .option("--out <file>", "write the draft here", "saktum-draft.yaml")
    .action(async (target: string[], o: { out: string }) => {
      const t = parseTarget(target); const s = await connect(t);
      try { const tools = await s.listTools(); const d = draftTools(tools as never);
        writeFileSync(o.out, renderDraft(target.join(" "), d));
        const acts = d.filter((x) => x.autonomy === "act").length, asks = d.filter((x) => x.autonomy === "propose").length;
        process.stdout.write(`Drafted governance for ${d.length} tool(s): ${acts} can act alone, ${asks} ask first, ${d.length - acts - asks} notify only, ${d.reduce((n, x) => n + x.blanks.length, 0)} decisions for you.\nWritten to ${sanitizeText(o.out)}. Every classification shows its evidence; fill the blanks, then follow next_steps.\n`);
      } finally { await s.close(); }
    });

  program.command("demo")
    .description("See permissions, autonomy, risk and receipts in 60 seconds: one shopping agent under three mandates")
    .option("--out <dir>", "folder for the demo's mandates, receipts and passports", "saktum-demo")
    .option("--story <name>", "grocery, travel, finance, coding, support, legal, marketplace, autonomy, network (the trust network, end to end), or all (grocery, travel, finance, coding, support, legal and marketplace)", "all")
    .action(async (o: { out: string; story: string }) => {
      const { runDemo } = await import("./demo.js");
      await runDemo(o.out, (l) => process.stdout.write(l + "\n"), o.story);
    });
  program.command("demo-server", { hidden: true })
    .description("The demo MCP servers (used by saktum demo)")
    .option("--story <name>", "grocery, travel, finance, coding, support, legal or autonomy", "autonomy")
    .action(async (o: { story: string }) => { const { startDemoServer } = await import("./demo.js"); await startDemoServer(o.story); });

  program.command("mcp")
    .description("Run Saktum Check as an MCP server (stdio), so coding agents can test, fix, diff and document MCP servers")
    .option("--packs <dir>", "directory of packs (default: the built-in packs)")
    .action(async (o: { packs?: string }) => {
      const packs = o.packs ? loadPackDir(o.packs) : existsSync(bundledPacks) ? loadPackDir(bundledPacks) : loadEmbeddedPacks();
      const { startMcpServer } = await import("./mcp-server.js");
      await startMcpServer(packs);
    });

  program.command("attest")
    .description("Turn a signed result into a compact signed attestation for your README or registry listing")
    .argument("<result>", "a signed result (saktum-report.json)")
    .option("--out <file>", "attestation file", "saktum-attestation.json")
    .option("--key <path>", "signing key file")
    .option("--publish", "also print a link that publishes it to the public Saktum trust ledger (a pre-filled GitHub issue)", false)
    .option("--vc", "also write it as a W3C Verifiable Credential (vc+jwt, issued by your did:key)", false)
    .option("--valid-days <n>", "how long the attestation is valid (v0.24; re-attest before then, for example on every release)", "90")
    .option("--badge <file>", "also write a README badge (SVG) showing the grades and the days left")
    .action((file: string, o: { out: string; key?: string; publish: boolean; vc: boolean; validDays: string; badge?: string }) => {
      const doc = JSON.parse(readFileSync(file, "utf8")) as Result;
      const v = verifyDocument(doc);
      if (!v.valid) throw new Error(`The result's signature is not valid (${v.reason}); attestations are built only from unaltered signed results.`);
      const att = signDocument(withValidity(buildAttestation(doc), Number(o.validDays)), loadOrCreateKey(o.key));
      if (o.badge) writeFileSync(o.badge, attestationBadgeSvg(att));
      writeFileSync(o.out, JSON.stringify(att, null, 2) + "\n");
      const c = att.claims, colour = (g: string | null) => ({ A: "2e7d32", B: "558b2f", C: "f9a825", D: "ef6c00", F: "c62828" } as Record<string, string>)[g ?? ""] ?? "757575";
      process.stdout.write(`Wrote ${sanitizeText(o.out)} (trust ${c.trustGrade ?? "-"}, agent readiness ${c.readinessGrade ?? "-"}; evidence: ${Object.entries(c.evidence).filter(([, x]) => x).map(([k]) => k).join(", ") || "none"}).\n`
        + `Valid until ${att.validUntil.slice(0, 10)}; re-attest before then (check the status: npx saktum attest-status ${sanitizeText(o.out)}).\n`
        + `Anyone can check it: npx saktum verify ${sanitizeText(o.out)}\n\nREADME badge:\n`
        + `[![Saktum trust ${c.trustGrade ?? "-"}](https://img.shields.io/badge/Saktum-trust%20${c.trustGrade ?? "-"}%20%C2%B7%20readiness%20${c.readinessGrade ?? "-"}-${colour(c.trustGrade)})](${sanitizeText(o.out)})\n`);
      if (o.vc) {
        const key = loadOrCreateKey(o.key);
        const cred = attestationToCredential(att, key.kid);
        const base = o.out.replace(/\.json$/i, "");
        writeFileSync(`${base}.vc.jwt`, signCredentialJwt(cred, key) + "\n");
        writeFileSync(`${base}.vc.json`, JSON.stringify(cred, null, 2) + "\n");
        process.stdout.write(`\nW3C Verifiable Credential: ${sanitizeText(base)}.vc.jwt (check it: npx saktum vc verify ${sanitizeText(base)}.vc.jwt)\n`);
      }
      if (o.publish) {
        const body = `Publishing a signed Saktum attestation to the public trust ledger. The bot verifies the signature and appends it.\n\n\`\`\`json\n${JSON.stringify(att)}\n\`\`\`\n`;
        const url = `https://github.com/soodhere/saktum-index/issues/new?title=${encodeURIComponent(`Attest: ${att.subject.server}`)}&body=${encodeURIComponent(body)}`;
        process.stdout.write(`\nPublish to the public trust ledger (opens a pre-filled GitHub issue; anyone can then verify it):\n${url}\n`);
      }
    });

  program.command("doctor").passThroughOptions()
    .description("Check your environment, and why a server will not start or connect")
    .argument("[target...]", "optional: the same target you would pass to check")
    .option("--env <KEY=VALUE>", "environment variable for a local server (repeatable)", collect, [] as string[])
    .option("--header <Name: value>", "HTTP header for a remote server (repeatable)", collect, [] as string[])
    .action(async (targetParts: string[], o: { env: string[]; header: string[] }) => {
      const r = await runDoctor(targetParts ?? [], o.env, o.header);
      process.stdout.write(r.text + "\n");
      exitCode = r.code;
    });

  program.command("verify")
    .description("Verify a signed Saktum Check result or attestation")
    .argument("<file>")
    .action((file: string) => {
      const doc = JSON.parse(readFileSync(file, "utf8")) as Result;
      // v0.28: attestations too (attest and publish tell people to verify them this way).
      if ((doc as unknown as { attestationFormat?: string }).attestationFormat) {
        const att = doc as unknown as { subject: { server: string }; claims: { trustGrade?: string | null; readinessGrade?: string | null }; validUntil?: string };
        const va = verifyDocument(doc);
        if (!va.valid) { process.stdout.write(`\u2717 NOT VALID: ${sanitizeText(va.reason)}\n`); exitCode = 1; return; }
        const lapsed = att.validUntil && att.validUntil < new Date().toISOString();
        process.stdout.write(`\u2713 Valid attestation by ${va.kid}\n  ${sanitizeText(att.subject.server, 80)}: trust ${att.claims.trustGrade ?? "-"}, agent readiness ${att.claims.readinessGrade ?? "-"}${att.validUntil ? ` \u00b7 ${lapsed ? "LAPSED on" : "valid until"} ${att.validUntil.slice(0, 10)}` : ""}\n`);
        if (lapsed) exitCode = 1; return;
      }
      const validate = compileContract("result.schema.json");
      if (!(validate as (d: unknown) => boolean)(doc)) { process.stdout.write(`Invalid result format: ${JSON.stringify(validate.errors?.slice(0, 2))}\n`); exitCode = 1; return; }
      const v = verifyDocument(doc);
      if (!v.valid) { process.stdout.write(`\u2717 NOT VALID: ${sanitizeText(v.reason)}\n`); exitCode = 1; return; }
      process.stdout.write(`\u2713 Valid signature by ${v.kid}\n  Grade: ${doc.grade ?? "-"} (score ${doc.scores.overall ?? "n/a"}) \u00b7 assurance ${doc.assuranceLevel ?? "L1"}\n  Runner: ${doc.run.runner}${doc.run.runner === "self" ? ` \u2014 ${SELF_SIGNED_NOTE}` : ""}\n  Packs: ${doc.packs.map((p: { id: string; version: string }) => `${p.id} ${p.version}`).join(", ")}\n  Tools fingerprint: ${doc.target.toolsFingerprint}\n`);
    });

  if (argv.length <= 2) { process.stdout.write(WELCOME); return 0; }
  // v0.23: saktum check --skill <folder> grades an agent skill (the check command otherwise needs a server target).
  const args = argv[2] === "check" && argv[3] === "--skill" ? [argv[0]!, argv[1]!, "check-skill", ...argv.slice(4)]
    : argv[2] === "check" && argv[3] === "--agent-card" ? [argv[0]!, argv[1]!, "check-agent-card", ...argv.slice(4)]
    : argv[2] === "check" && argv[3] === "--agent-files" ? [argv[0]!, argv[1]!, "check-agent-files", ...argv.slice(4)] : argv;
  try { await program.parseAsync(args); }
  catch (e) {
    const err = e as { code?: string; exitCode?: number; message?: string };
    if (err.code === "commander.helpDisplayed" || err.code === "commander.version") return 0;
    if (!String(err.code ?? "").startsWith("commander.")) process.stderr.write(`${sanitizeText(err.message ?? String(e), 300)}\n`);
    return 2;
  }
  return exitCode;
}

const invokedDirectly = (globalThis as { __saktumRunMain?: boolean }).__saktumRunMain === true || import.meta.url === `file://${process.argv[1]}` || /(?:main\.ts|saktum|saktum\.mjs)$/.test(process.argv[1] ?? "");
if (invokedDirectly) {
  // Exit only after stdout has flushed: piped output is asynchronous on macOS and could otherwise be cut off.
  // An empty write's callback runs after everything queued before it has been flushed.
  main().then((c) => { process.stdout.write("", () => process.exit(c)); });
}
