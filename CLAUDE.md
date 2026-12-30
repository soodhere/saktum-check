# CLAUDE.md: working rules for this repository

Saktum Trust Check tests MCP servers and agents (conformance, sign-in, security, function, agent experience) and produces a score, fixes and a signed, verifiable result. It is the base of the Saktum platform: its contracts, engine, transports and signing are reused by hosted certification, bounties and the gateway (from April 2027). **Nothing here is throwaway.**

Plan of record: "Saktum Trust Check — product, design and release plan to 1.0" (Baseline 7.0, v0.1.1 shipped publicly; public name Saktum Check, internal name Trust Check). Current step (rebaselined 3 Nov 2026): **finish Infrastructure by 16 Nov**, then v0.1 private beta by 30 Nov; v0.2 14 Dec; public launch with v0.3 about 19 Jan 2027; v1.0 by 30 Apr 2027.

## Commands
- `pnpm install` · `pnpm build` (tsc project references) · `pnpm test` (Vitest; spawns fixture servers)
- `pnpm saktum check -- <command that starts a server>` or `pnpm saktum check https://host/mcp`
- `pnpm saktum verify saktum-report.json`
- Fixtures: `pnpm fixture:good|broken|malicious` (add `--http 0` for Streamable HTTP)

## Repository map
- `contracts/` JSON Schemas (2020-12): pack, result, test cases, call envelope, receipt. **Change contracts first, then code.** Every schema has an example in `contracts/examples/`.
- `packs/` checks as data (YAML). Steps use a closed set of actions; logic lives in named analysers.
- `packages/testkit-core` engine: pack loader (signature-aware), runner, analysers, scoring, sanitiser.
- `packages/transports` MCP sessions over Streamable HTTP and stdio via the official SDK, read **tolerantly** (see ADR 0006).
- `packages/sign` RFC 8785 canonical JSON, Ed25519 detached JWS, did:key, local key storage.
- `packages/report` terminal and HTML renderers.
- `packages/cli` the `saktum` command.
- `fixtures/` good, broken, malicious and raw-protocol servers. `corpus/` real servers for validation runs.
- `docs/adr/` architecture decisions. Read them before changing anything structural.

## Non-negotiable rules
1. **Untrusted input.** Everything from a tested server is hostile. No server text reaches a terminal, report or log without `sanitizeText` (terminal) or `escapeHtml(sanitizeText(...))` (HTML). Responses are size- and depth-limited.
2. **Packs are data.** Never execute code from a pack. New logic goes into `analysers.ts`, versioned with the engine.
3. **Testing the tests.** Every scored check needs a fixture where it passes and one where it fails (`test/packs.test.ts` enforces this).
4. **Deterministic scoring.** Weights: critical 5, high 3, medium 2, low 1. Trust score = conformance 30%, sign-in 30%, security 40%; any failed critical check caps it at 49. Agent experience, functional tests and context cost are reported, never part of the trust score. No model ever decides a pass or fail.
5. **Inconclusive is not fail.** Timeouts, network errors and size limits produce `inconclusive`. A server that answers wrongly produces `fail`.
6. **Safety model.** Passive checks run against anything. Active checks and side-effect tests run only with `--active` against owned targets. Local servers get a minimal environment; secrets only via explicit `--env`.
7. **Honest signatures.** Local results are "self-run, self-signed": they prove integrity, not independence. Say so in every report.
8. **Polite.** Low concurrency, timeouts, identifying user agent (`saktum-trust-check/...`).
9. **Formats are versioned contracts** (`packFormat`, `resultFormat`, ...). Additive changes only within a minor version; breaking changes need a new major and a migration.
10. **Standards first**: MCP specification, JSON Schema 2020-12, JSON-RPC 2.0, OAuth RFCs, SARIF, RFC 7515/8785, did:key, CWE references.

## Definition of done (every change)
Typecheck and tests pass on Linux, macOS, Windows; new checks have passing and failing fixtures; no secret or raw payload in any output; docs updated; corpus run shows no new false positives.

## Lean backlog (Baseline 1.7), in order. Do the smallest thing that ships.

### Infrastructure, minimum before v0.1
- [ ] Release workflow: changesets, npm publish with provenance, SBOM (set up; do not publish until the employer IP confirmation)
- [ ] Nightly corpus runner over `corpus/corpus.yaml`, diffing against the previous run (the false-positive safety net)
- Later in the step, only if time allows: benchmarks in CI, pack-signing key ceremony, docs site skeleton, recovery runbook

### v0.1 private beta (target 30 Nov): beta users test their own, trusted servers
- [ ] Every check carries its OWASP MCP Top 10 ID in `references` (started in the packs); reports show an "OWASP MCP Top 10 coverage" section listing categories tested in this run and those planned (Baseline 3.3)
- [ ] Auth pack: 5 passive metadata checks (`auth.https`, `auth.www-authenticate`, `auth.resource-metadata`, `auth.server-metadata`, `auth.invalid-token`), each with passing and failing fixtures (add an OAuth-metadata fixture server)
- [x] `sec.secrets.exposed` and `sec.errors.leakage` (secrets, stack traces, paths in results and errors)
- [x] Context cost in money: `--price-per-mtok <n>` (user-set), shown next to tokens; never part of the trust score
- [ ] Human layer first: letter grade (A 90-100, B 80-89, C 70-79, D 50-69, F below 50 or any failed critical check) and a three-sentence plain-language summary at the top of terminal and HTML reports; "why this matters to your users" line on every finding. Plain words first, technical detail second. Publicly the tool is "Saktum Check".
- [x] Basic `saktum doctor`: runtime and version, npx and NVM on PATH, server starts, needs network or credentials at start, handshake
- [ ] Invite the beta users (see the Trust Check plan's evidence section)

### v0.3 additions (public launch)
Framework tags on every finding (NIST AI RMF function and Generative AI Profile, ISO/IEC 27001 and 42001 control areas, OWASP Top 10 for LLM applications, OWASP Top 10 for agentic applications, MITRE ATLAS, CWE), resolved from a signed framework reference catalogue (data file shared with Govern), shown in reports and SARIF. GitLab CI and Azure DevOps templates alongside the GitHub Action.

### Contracts note (Baseline 2.0)
The call envelope has an optional `context` (task, process, orchestrator, rationale, executor) and the receipt an optional `explanation` and `compensates` link, for the gateway's governance features (main plan LLD 39). Keep them optional and additive.

### Deferred to v0.2 (before the public launch)
Docker sandbox for local servers; remaining passive checks; (v0.3: badge with grade and date that fades after 90 days or when tools change; shareable report-card image); basic `saktum test`; active checks with proof of ownership; sign-in registration and redirect checks; lock file and "what changed"; `explain`; signed pack feed.

## Scope discipline (Baseline 4.0)
- Each release ships its **core** scope only (see the plan's 4.0 table). Stretch items wait for Saktum Check 1.1 (Jun 2027) or 1.2 (Sep 2027): `--semantic` mode, memory-leakage and unsafe-delegation tests, compensation tests, `inspect`, `docs`, open benchmark publication, VS Code preview.
- v0.9 includes `--registry <path>`: write the signed result into `evidence/test_results/` of the open governance registry format.
- New ideas go to the backlog by default; they enter a release only by replacing something of equal size, or after a decision gate. If a task is not in the current release's core, ask before building it.

## Traceable conformance (Baseline 4.1)
- Every check gets a structured `normative` list (source, version, clause, level MUST/SHOULD/MAY/best-practice). Four checks are filled; fill the rest by v0.3 and **verify clause wording against the current MCP specification and RFCs** (entries marked `verify-latest`).
- Generate the public traceability matrix and test specification from the packs (never hand-written separately). Publish accuracy (false-positive and false-negative rates) per check from the corpus.
- Every report states its assurance level; Saktum Check results are L1 (self-tested).

## Standards-traced core (Baseline 5.0)
Read docs/adr/0007-0010. Core additions: clause traceability for sign-in checks; token-passthrough and audience check (v0.2); refresh-rotation reporting (v0.4); OpenSSF Scorecard signals (v0.5); Saktum Agent Security Profile Baseline tests (draft at launch, conformance in v1.0); every report states its assurance level (L1). Saktum's own releases target SLSA level 3.

## Pre-execution freeze (Baseline 6.0)
- The plan is frozen. Do not add scope: anything new goes to a BACKLOG.md entry with its source, for review at the next decision gate.
- Exception: a public MCP incident becomes a fixture and regression test in the incident library (start at v0.3; supply-chain patterns in v0.5).
- v0.5 report: flag tool sets enabling the lethal trifecta (private data + untrusted content + external communication) using capability classes.
- Never claim that nobody certifies AI: Saktum's evidence feeds AIUC-1, CSA STAR for AI, HITRUST AI and ISO/IEC 42001 audits.

## Four-week cadence (Baseline 6.1): the only work until 13 Dec 2026
Goal by Tue 8 Dec: 5 developers ran it on their own servers, 3 fixed a finding, 2 quotes. v0.1 scope, exactly:
- [x] Grade (A 90-100, B 80-89, C 70-79, D 50-69, F below 50 or any failed critical) and three-sentence plain summary
- [x] Five sign-in metadata checks (HTTPS, WWW-Authenticate, protected-resource metadata RFC 9728, server metadata RFC 8414, invalid-token rejection) with an OAuth fixture server
- [x] `sec.secrets.exposed` and `sec.errors.leakage` with passing and failing fixtures
- [x] Context cost in money (`--price-per-mtok`) and largest tools
- [x] Basic `saktum doctor`
- [x] OWASP MCP Top 10 coverage section in reports; one-page quickstart
- [x] Single-file bundle `saktum.mjs` (esbuild) attached to a private GitHub Release
Not in scope: Docker sandbox, GitHub Action, hosted services, telemetry. See docs/BETA.md for invites and metrics.

## v0.1.0 built and validated (16 Nov 2026)
24 checks in 5 packs (conformance 6, auth 6, security 5, agent experience 3, performance 4); 62 tests. Validated on 37 real
npm and Python servers (31 assessed): see docs/VALIDATION.md for results and the six Saktum bugs the run found and fixed.
Observation for the December gate: grades cluster at A because v0.1 checks are mostly hygiene; v0.2's active and deeper
sign-in checks will differentiate. Revisit severity weights (for example missing danger annotations) with beta feedback.
Before inviting users: run a few real remote servers, with and without a token (the sandbox could not reach any).
Next: push to the private repository, tag v0.1.0, invite beta users (docs/BETA.md, docs/QUICKSTART.md).

## Status (Baseline 7.0, 17 Nov 2026)
- PUBLIC: github.com/soodhere/saktum-check and npm `saktum` (v0.1.1). Releases: bump the version in npm/package.json,
  packages/cli/package.json, ENGINE_VERSION and the user agent, then Actions > release > Run workflow with the same version.
- Until the 13 Dec gate: v0.1.x fixes from public feedback only. Gate: at least 10 people giving feedback, at least 3
  server reports, and a clear v0.2 priority. v0.2 scope is chosen from the Discussions poll and issues.
- Posture: public repository, no LinkedIn promotion. Never name specific servers' findings in public.

## v0.2.0 (22 Nov 2026): functional testing and transparency
Functional pack (active: respond, output schema, graceful errors, survival); provider test cases (`saktum test`,
docs/TESTS.md); load (latency percentiles, 1/5/20 concurrency, memory growth); conservative capability profile and
lethal-trifecta warning; trust card and scope of run in every report; `saktum checks` (docs/CHECKS.md); `--ignore` with
reasons; `--badge`. Safety: tools are called only with --active, only read-only tools unless named with --call or in a
test case; destructive tools never automatically. 94 tests; validated passive on 30 servers and active on 7 with no
false failures (docs/VALIDATION.md). Keep capability inference conservative: any new rule must be re-reviewed on the corpus.

## v0.3.0 (23 Nov 2026): the provider toolkit
fix (annotation suggestions as TS/Python code, conflicts), snapshot/diff (tool lock file, breaking and risky changes,
semver advice, CI exit code), docs (tools table, client configuration), packet (security packet from a verified signed
result; provider statements marked unverified), sec.http.origin (local HTTP servers must refuse foreign origins: DNS
rebinding), ax.client-compat (informational), negotiated protocol version recorded. 108 tests.

## v0.4.0 (24 Nov 2026): agents, set-ups and CI
saktum mcp (Saktum as an MCP server; dogfood trust A, readiness A, functional 4/4), attest (signed attestation from a
verified result; L1 to L4 evidence only), scan-config (client configurations; consent; secrets never printed; total
cost, duplicates, look-alike tools, allowlist), SARIF 2.1.0 and baseline (fail only on new findings), Action inputs
sarif and baseline, server.json for the official MCP Registry. 122 tests.
Shift left (also v0.4.0): init (TS with the MCP SDK and zod; Python pinned to mcp<2, since the v2 SDK renamed FastMCP to
MCPServer; both templates validated end to end at trust A, readiness A, functional 6/6), lint (only files importing an
MCP SDK; file and line; SARIF), call --save-test, check --watch, skill pack (skills/, agents/).
First run (also v0.4.0): `saktum` with no command shows four journeys; README "Start here"; website install buttons
(Cursor and VS Code links, Claude Code command). Feature freeze after v0.4.0 until census v2 and update 3. 126 tests.
Enterprise (also v0.4.0): policy as code (contracts/policy.schema.json; --policy on check, scan-config and the Action;
exceptions with reason, approver and expiry), saktum fleet (organisation inventory from many scan-config outputs; command
lines redacted), CycloneDX SBOM attached to every release (scripts/sbom.mjs), docs/ENTERPRISE.md with the MCP Trust Pilot.
133 tests.
Trust ledger (also v0.4.0): Certificate Transparency for MCP servers. ledger.ts (append-only, hash-chained, signature-
verified; tamper-evident), CLI ledger verify/find/append, attest --publish (pre-filled issue link), allowlist
--from-ledger --trusted-signers; the bot lives in saktum-index (.github/workflows/ledger.yml; never runs anyone's code).
Agent governance preview (also v0.4.0): agentid.ts (mandate contract: did:key agent, owner-signed scope and expiry),
receipts.ts (receipt-contract instances signed by the agent side, hash-chained; path summary with retry storms), proxy.ts
(stdio relay: observe or --enforce; arguments stored as digests). Real run: memory server, read-only mandate, write
blocked, receipts verified. 143 tests. Next for this line: bilateral receipts and HTTP in the gateway.

## v0.5.0 (25 Nov 2026): trust you can see, and the pilot kit
passport (server: identity, interface, maturity, verification; agent: mandate and receipt timeline with repeated calls
highlighted), ledger pages (public passport per ledger entry and a gallery; generated by the ledger bot), assess
(executive MCP Trust Assessment from fleet, policy and receipts), docs/PILOT.md (playbook, proposal, letter of intent,
discovery questions including bounty interest). 152 tests. Bounty marketplace deferred until interviews show demand.
Packaging rule (25 Nov 2026): saktum-index zips must never contain docs/ledger/ledger.jsonl or docs/passports/ (the
ledger is append-only and lives only in the repository; copying a starter file over it once emptied the public ledger,
restored from git history).

## v0.6.0 (26 Nov 2026): plugs into what you run, and pays for itself
watch (allowlist re-checks: changed tools, grade drops, unreachable; webhook; daily workflow template), receipts export
--otel (OTLP/JSON, GenAI semconv execute_tool + saktum.* attributes), attest --vc and vc verify (W3C VC 2.0 as vc+jwt,
EdDSA, did:key issuer), roi and the assessment business case (assumptions always shown). ADR 0012 interoperability. 157 tests.

## v0.6.1 (26 Nov 2026): risk-aware trust, permissions, and the demo
risk.ts (R0 to R4 from capabilities and annotations; shown with grades; policy maxRiskTier), mandate v0.2 (autonomy
notify/propose/act, argument constraints, daily limits, approval threshold, disclosures, delegation off by default;
contract updated), decideCall with reason codes enforced by the proxy before each call (money tools denied unless
granted; daily usage from the receipt log, which records only governed values), agent risk tier, Agent Passport
permissions table, ax.payments-idempotent (informational), `saktum demo` (built-in shop server, three mandates, signed
receipts, passports). 162 tests.

## v0.7.0 (26 Nov 2026): the trust model in code (supersedes the unreleased 0.6.1)
vocab.ts (commerce and travel vocabularies; semantic bindings declared in tool _meta io.saktum/bindings and
io.saktum/action, or inferred from argument names; action classes), mandate v0.3 (purpose, actions with autonomy,
rules, preferences, substitution, upsell, approval triggers, counterparties, data sharing; contract updated),
decideIntent with rationale (rules checked, preferences, flags) applied by the proxy after decideCall, describeMandate
(plain language), passports with instructions and per-step reasons, `saktum agent create --intent`, `saktum bindings`,
`saktum demo` (grocery and travel stories; autonomy story kept). Includes 0.6.1: risk tiers, permissions, reason codes.
167 tests.
v0.7.0 also closes the honest gaps: personal-data fields and enforced data sharing (data-not-permitted), operator
countersignature (cosign; checkMandate ignores it; checkOperator verifies it against mandateDigest), revocation
(agent revoke; proxy --revocations; code revoked), agent software, trust statement (track record, never a score), and
the demo shows a hidden-instruction attack held by the mandate, data kept from a hotel partner and the stop button. 171 tests.
v0.7.0 final additions (unreleased until now, so folded in): enterprise data classes (enterprise.data_class enforced
through dataSharing like personal data), signed single-use approvals of exactly one action (approvalRequestId over
mandate digest, tool and argument digest; agent approve; proxy --approvals; receipts record "approved by"), mandate
digest normalised through JSON, finance demo story. All seven board questions (Snowflake ebook list) answered. 174 tests.

## v0.8.0 (28 Nov 2026): from trust to a marketplace (the October vision's market half)
market.ts: identity chains (organisationRoot, issueCredential signed without chain then chain attached, verifyChain link
by link, findOrphans), manifests (intents from action classes and bindings; signed by publisher) and searchCatalogue,
agreements (draft by provider from DEFAULT_TERMS, accept by invoker countersignature, verifyAgreement), wallet
(double-entry prepaid tokens; chargeCall refuses on insufficient credit), usageStatement, kpis. Proxy: --credential
(identity-chain), --agreement (no-valid-agreement, outside-agreement), --wallet (insufficient-credit); receipts carry
metering. Contracts: credential, manifest, agreement, bounty (11 total). CLI: org, identity, manifest, catalog,
agreement, wallet, usage, kpi, bounty validate. Demo story marketplace. 179 tests.
v0.8.1: agent maturity A1-A5 (agentMaturity, evidence-based, shown in Agent Passports); marketplace demo mandate gains
an approval threshold so it is Bounded; demo agents earn A4 (A5 needs a 10-action track record). 180 tests.

## v0.9.0 (29 Nov 2026): evidence for governance
crosswalk.ts (EU AI Act, NIST AI RMF, ISO/IEC 42001, OWASP LLM Top 10 2025, DORA and NIS2, GDPR and DPDP; coverage
covered/partial/gap; DISCLAIMER: supports evidence, never compliance), `saktum evidence`, assessment evidence card,
docs/EVIDENCE.md generated from the crosswalk. Coding-agent story (code vocabulary, deploy action class; production
waits for a signed approval; another repository's secret blocked). Assurance shown in words on passports. 184 tests.

## v0.10.0 (30 Nov 2026): enterprise pilot-ready
bridge (remote Streamable HTTP server as local stdio, so the proxy governs it unchanged; headers never logged),
protected keys in loadOrCreateKey (env:VAR, keychain:NAME via macOS security, Linux secret-tool, Windows DPAPI),
approvals by link (recordPending/listPending; proxy --approval-webhook and --approval-url; approvals list|serve with a
one-time token on localhost), receipts view (combined verified HTML), --bindings override, agents scan and assess
--agents-inventory, security pack (SECURITY.md, THREAT-MODEL, DATA-FLOW, VENDOR-QUESTIONNAIRE), pilot kit
(scripts/pilot, templates, PILOT.md rewritten: free design-partner pilots first). 189 tests.

## v0.12.0 (1 Dec 2026): trust you can verify (closes S1-S15 of the trust and security review)
trust.ts (keyedDigest, signRevocation/validRevocation, revokedInChain, approvalUsedInChain, checkpoints and witnesses,
verifyDomain), webauthn.ts (passkey registration and assertion, ES256 and EdDSA), ledger statements (key-rotation with
proof of possession, revocation by the target's signer; ledgerStatus), external signer (--key exec:), signed chained
wallet (verifyWallet; chargeCall refuses an invalid wallet), proxy: remote and chain revocation, chain single use,
keyed digests, fail-closed, tool pinning, checkpoints, per-request approval tokens; approvals serve with per-request
links and passkeys; bridge --header-env; org verify-domain; ledger rotate|revoke-entry|checkpoint|witness|check;
receipts checkpoint; wallet verify; self-verify. RFC 8785 vectors. Actions pinned by commit, CodeQL, Scorecard,
Dependabot, Sigstore-signed bundle, bots pinned to an exact version. Threat model v2, security architecture, hardening.

## v0.13.0 (2 Dec 2026): close the nine gaps
guards.ts (findSecret by pattern name; findHiddenInstruction with broad result patterns; resultText), credential
scope.tools and maxDepth (issue-time narrowing, expiry no later than the issuer, verifyChain attenuation and depth,
effective tools), proxy: outside-credential-scope, secret-in-arguments (values never recorded), result guard (flags;
--quarantine-results withholds), outputDigest in receipts; identity issue --minutes --tools --max-depth; crosswalk adds
iso-27001, osfi-e23, ca-sb53 (not applicable); support vocabulary and story.

## v0.14.0 (3 Dec 2026): industry-ready governance
Credential scope.where (attribute-based resource scope; narrowing at issue and in verifyChain; proxy checks bound
arguments), rule op "present" and per-rule action classes, mandate review sampling (proxy flags review-sampled;
receipts review queue), legal vocabulary, legal story. Website: legal-tech industry demo (Maple Path Immigration Law).

## v0.15.0 (30 Nov 2026): guardian-grade
intersectScopes and proxy --on-behalf-of (outside-user-permissions; receipts onBehalfOf); steering guidance in refusal
_meta io.saktum/guidance and self-corrected flags (kpi selfCorrected, escalations); signPolicy/verifyPolicy with
sidecar .sig.json enforced in loadPolicy (SAKTUM_POLICY_APPROVERS, SAKTUM_POLICY_MIN); gateAgent and agents scan --gate;
evidence --package. Legal story shows self-correction.
Also in v0.15: reinstateMandate/reinstatementOf (signed restart naming the approver and evidence; proxy honours it over file,
chain and remote revocations), receipts enforcement, handoff provenance (proxy --handoff-from; receipts trace), cluster
limits (proxy --cluster; shared JSONL usage file; code cluster-limit). Platform-first: no in-process SDK for now.

## v0.16.0: governance drafts
draftTools/renderDraft (draft.ts) and saktum draft: per-tool class, risk, bindings with evidence, suggested autonomy
(destructive or unclassified-and-changing tools propose), blanks, next steps. Platform-first; no code scanning.

## v0.17.0: open receipts and starters
conformReceiptLog and saktum receipts conform; docs/RECEIPTS-SPEC.md; starters/ (Claude Desktop, Cursor, VS Code).
Website: /check (commands for check, draft and proxy; nothing uploaded). Public per-server lookup deferred: census
per-server data is private and servers are never named negatively.

## v0.18.0: evidence others can check
v018.ts (outcomeOf, verifyReceiptsWithTrust, verifyDocWithTrust, countersignLog, verifyCountersigns, traceRecord in TRACE's
signing format, lookalikeOf), popular-mcp.ts, OWASP ASI crosswalk, proxy flows/breaker/guardPatterns/bounded maps, bridge
bounds, receipts verify --trust/--require-countersign, receipts countersign, receipts trace-record, verify-doc, reference,
evidence --strict, plugin/, .claude-plugin/, starters/confined, scripts/bench-proxy.ts, scripts/check-links.mjs.
Also in v0.18: quorum approvals (MandateBindings.quorum; approveAction/consumeApproval), decision records (result.bom), model and
promptHash bindings (agent create --model/--prompt-file; proxy --prompt-file; prompt-drift), trustScore and agent score, ledger
"anchor" statements (receipts anchor; verify --anchor), action.yml draft/gate/evidence inputs. Deferred: TEE gateway, ML-DSA,
memory governance, Cedar.
Also in v0.18: v018c.ts (protocolFacets, parseCedar/evaluateCedar subset, memorySnapshot/memoryDrift, importDecisions), proxy ask()
helper with toxic-flow approvals, destructive facets, Cedar, memory-drift, quarantine; console.ts (saktum console); a2a.ts
(saktum a2a-proxy, protocol "a2a"); saktum memory snapshot/check; saktum ingest --from agt|otel.

## v0.19.0: adoption and depth
setup.ts (runSetup, undoSetup; SAKTUM_SETUP_LAUNCHER for tests), console token and multi-set inbox, Cedar in/like/contains,
proxy quarantine() with secrets and toxic signals, a2a requireSigned/signOutbound and a2aProof, receipts csv.

## v0.20.0: central gateway and enterprise fit
gateway.ts (addGatewayAgent, startGateway: one proxy per agent and server; launcher option for tests), v020.ts
(simulatePolicy, learnTools, verifyOidcToken, approvalMessage), proxy idpUser and notifyWebhook, policy simulate and
learn, fuzz tests in test/v020.test.ts.

## v0.20.1: fixes found by running the Saktum Academy course end to end
Mandate schema accepts quorum, model and promptHash (agent create --quorum/--model/--prompt-file were rejected);
listPending(path, required) keeps two-person requests listed until enough approvals (approvalsRequired(m)); approvals
list shows the exact action and approvals so far (--mandate); agent approve refuses ids that are not pending (--force to
pre-approve) and accepts named approvers; the gateway lists tools when it starts a server (read-only tools recognised);
check's OWASP MCP notes describe current coverage instead of old version plans. Course source in course/ (lessons.py, run_course.py, build_site.py, kit/); run course/run_course.py before each release.

## v0.21.0: traction (free entry points that spread)
v021.ts: assessExposure/mergeExposure (passive; configuration and coding-agent settings only; credentials counted, never
output; URL passwords and home folders redacted), repository rules (parseRepoRules, decideToolUse, DEFAULT_RULES_YAML,
claudeCodeHookOutput, withClaudeCodeHook; rules only tighten; observe mode), workSummary/workSummaryMarkdown, maintainerRequest
(never posts), grcCsv (formula injection neutralised). report/exposure.ts renderExposure (partner brand). CLI v021cmd.ts:
exposure, rules init|check|validate, hook claude-code (PreToolUse JSON; signed receipts with protocol "agent-tool" under a
lock), receipts pr-summary|bundle, request, evidence --grc. Crosswalk adds SOC 2 and ISO 27001 A.8.25-28. Action: target
optional; rules and receipts inputs. Envelope protocol enum adds "agent-tool" (additive).
v0.21.0 review fixes (before release): parseClientConfig reads Claude Code projects[folder].mcpServers (scope; setup rewrites
in place); exposure adds VS Code user config; rules init prefers an installed saktum (--npx/--installed), rules status
proves the hook blocks (a failing hook means Claude Code allows); receipts default to one file per session in
.saktum/receipts/ (receiptFileFor; pr-summary and bundle accept folders); PostToolUse receipts ("ran") and askedThenRan;
secrets_except for test files; reasons never echo a command carrying a credential.
Proof of use (v0.21.0): exposure --contribute (exposureContribution, contributionUrl: counts and fixed labels only, a
pre-filled issue the person submits or not), rules badge (README badge, topic saktum-rules), "Generated by Saktum" links in
PR summaries and exposure reports. saktum-index: scripts/exposure.mjs + workflows/exposure.yml (strict allowlist, never
executes the body; docs/exposure), scripts/adoption.mjs + workflows/adoption.yml (weekly public signals with history;
docs/adoption). Packaging rule extended: saktum-index zips must never contain docs/exposure/contributions.jsonl or
docs/adoption/history.jsonl (append-only data that lives only in the repository).

## v0.22.0: close the gaps from the 7 Dec competitive review (Stacktrace, Armorer, GrayPass)
packages-check.ts (packageInstalls across npm/PyPI/crates.io/RubyGems/Go, packageLookalike with transposition-aware
distance against POPULAR_PACKAGES plus POPULAR_MCP_PACKAGES, osvCheck: exact versions only, names and versions only,
undefined when unreachable). Rules (additive, defaults for older files): packages {lookalike, vulnerable, osv, allow},
servers {approved, unlisted}, git {protected_branches, force_push, secrets}; "--no-verify" asks. v022.ts: Cursor hook
adapter (beta; no pre-edit hook in Cursor), generic JSON hook (exit 2 on deny), git pre-push/pre-commit decisions and
fail-open hook scripts (block only on exit 3), mergeRules (only tightens; approved servers intersect), managed settings
(paths confirmed from Claude Code: /Library/Application Support/ClaudeCode, /etc/claude-code, C:\Program Files\ClaudeCode),
callsContribution (opt-in north star; counts only; only VERIFIED/INCOMPLETE logs count). Exposure: skills (hidden
instructions, scripts; contents never output), EXP-MIXED-TRUST, agentMaps (seven parts, headline), exposureStory, org
merge of maps, report sections (agent map, coding-agent activity via --receipts). CLI v022cmd.ts: shared decideHook
(org rules, OSV, --detector that only tightens) for claude-code/cursor/generic; hook git; rules init --cursor --git-hooks
(approved servers from .mcp.json and ~/.claude.json); rules managed; receipts contribute; console story line. Browser
build: web/build.mjs bundles the real exposure code (heavy modules stubbed) for saktum.vercel.app/exposure-check; a test
keeps it equal to the CLI. saktum-index: scripts/calls.mjs + workflows/calls.yml (strict allowlist, self-reported,
never executed), exposure allowlist extended, open numbers grouped by flywheel loop.
Packaging rule extended: saktum-index zips must never contain docs/calls/contributions.jsonl either.
Moved to later: cost next to risk (needs tool definitions per agent; with the Team fleet view).

## v0.23.0: the team view, a UI for every agent, cost next to risk (built 7-8 Dec 2026; 0.22 was folded in, never published)
v023.ts (core): transcriptUsage/lastModelOf (Claude Code transcript JSONL: message.model and usage, deduplicated by
message id; content never read), costOf/priceFor (dollars only from cost.prices; undefined if any model is unpriced),
signed model approvals (subject "repository" or "mandate:<digest>"), signed agent blocks (.saktum/blocked.json; every
entry honoured), buildRegistry (coding agents per repo, mandated agents verified/self-registered, MCP clients; Usage and
PostToolUse receipts are not actions; a held call counts as asked), teamView/orgGaps, checkSkill (static; quoted
injection phrases in documentation are not findings), parseDetector. Rules: models {approved, unapproved}, cost
{prices}; mergeRules intersects approved models. Hooks: blocks first, then the model check from the transcript tail
(256 KB), model in each receipt's context; Stop/SessionEnd write a Usage receipt when usage changed. CLI v023cmd.ts:
model approve/list, agents list (default)/block/unblock (attached to the existing agents command, which keeps scan),
team (+ vault, --webhook), check-skill (and `check --skill`, rewritten in main), gather() shared with the UI. Proxy:
--detector, --model/--model-approvals (ask via the approvals path). ui.ts: one page, token in the URL fragment, polls
/api/state every 1.5 s, POST approve/block/unblock; uidemo.ts: temporary folder, own keys, simulated agents through the
real hook path. Course: lesson 17 "Agents, the team view and the UI" (69 automated steps). Tests: test/v023.test.ts.

## v0.24.0: fast and solid, agent identity both ways, design-partner ready (built 8 Dec 2026; Sprints 1-3 of Rebaseline 20.0)
Release steps: the engine version now lives in packages/testkit-core/src/version.ts (not engine.ts).
Speed: hooks.ts is the lean hook path (imports only @saktum/testkit-core/lean); launcher.ts is the npm bin and runs
`hook claude-code|cursor|generic` itself (fastargs.ts), otherwise imports saktum.mjs; entry.ts is the bundle entry
(dynamic import of hooks or main; main runs when globalThis.__saktumRunMain). Rules parse is cached by sha256 of
ENGINE_VERSION + text in ~/.saktum/cache/rules (SAKTUM_CACHE_DIR). lastLogEntry reads the log backwards in 64 KB steps.
logcache.ts: readVerifiedLog keeps a running sha256 of the verified prefix, re-hashes it each read, verifies only new
entries (verifyReceiptChain(entries, after)); a line without a trailing newline is ignored. did:key decode is cached.
test/perf.test.ts holds the budgets. Domain split step 1: rules.ts, exposure.ts, redact.ts, patterns.ts, version.ts,
lean.ts (v021/v022/v023/fleet re-export what moved). store.ts: EvidenceStore (FileStore only, SAKTUM_STORE=files).
Identity: agentcard.ts (brands, look-alikes with common-word and digit-swap rules, JWS over the canonical card without
`signatures`, jwk or https jku), v024cmd.ts: check-agent-card (`check --agent-card` rewritten in main), a2a-proxy
--verify-card warn|deny/--card. Schemas: 34 in contracts/, every embedded one registered (contracts.ts), run `pnpm embed`.
Sprint 3 (v024.ts): withValidity/attestationValidity/attestationBadgeSvg; reviewAnswers (evidence vs vendor; never
guessed) and reviewMarkdown; pilotHealth (seven checks over teamView). Commands: attest --valid-days/--badge,
attest-status (exit 1 lapsed, 2 bad signature), review-pack/verify-pack (signed review-pack.json manifest of sha256s),
pilot init (spawns `rules init --dir <repo> --cursor --git-hooks`)/pilot status. Action: reattest (key from
SAKTUM_ATTEST_KEY) and attestation-status. Release: npm Trusted Publishing (OIDC), NPM_TOKEN only as a fallback.
Census: scripts/agentcards.mjs in saktum-index (totals only). Tests: test/v024.test.ts, test/perf.test.ts.
v0.24 also carries the v0.25 list (8 Dec): commits.ts (receiptTrailer over `saktum-commit-v1\n<patch-id>\n<signedAt>`,
Ed25519 via the hook key; checkCommits; agentCoauthor), git commit-msg hook (v022cmd commitMsgHook: git diff --cached
DIFF_FLAGS | git patch-id --stable, git interpret-trailers --in-place, receipt operation "Commit" in session-git.jsonl),
`commits check <range> --require agent|all --signers`, Action inputs commit-receipts/commit-signers. Pilots start in
observe (setMode on org rules and each repo; `pilot enforce`); UI live kind "would-block" from the would-deny flag.
frameworkMap/frameworksMarkdown (FRAMEWORKS.md in review packs), siemEvents/siemLine and `receipts siem`.
bundle.mjs writes the CycloneDX SBOM from esbuild metafiles (dist-bundle/saktum.sbom.cdx.json); scripts/sbom.mjs checks it.
a2a.ts: proxiedCard (GET /.well-known/agent-card.json rewritten to the proxy), header passthrough, SSE streaming,
JSON-RPC parse errors; default allow list has 1.0 and 0.3 names; --public-url. agentcard.ts reads supportedInterfaces.
docs/INTEROPERABILITY.md has the A2A TCK method and numbers; glama.json at the root.
v0.24 also adds `saktum replay` (9-10 Dec, after a co-founder candidate's "too much enterprise sales" feedback; the
plan is bottom-up first): replay.ts parses Claude Code transcripts (~/.claude/projects/**/*.jsonl, CLAUDE_CONFIG_DIR),
dedupes tool_use ids, checks each action with decideToolUse against this repo's rules or the defaults, and reports
counts by short labels (actionLabel), examples with secrets removed (actionDetail), and a counts-only --markdown.
Schema contracts/replay.schema.json (36 contracts). Sample history: course/kit/claude-history. README opens with replay.

## v0.25.0: see it, check it, share it (built 10-11 Dec 2026; Rebaseline 22.0, traction first)

- `saktum wrapped` (packages/testkit-core/src/wrapped.ts, cli v025cmd.ts): a year in review from Claude Code and Codex
  history. Counts only by design: no project names, paths, file names or hosts; commands only from the KNOWN list
  (unknown ones are dropped, so private tool names never appear). Writes an SVG card (1200x630) and an HTML page (PNG
  download and copy share text in the page, no external scripts). Share text ends with `npx saktum wrapped`.
- Codex history: `parseCodexSession` in replay.ts reads ~/.codex/sessions rollout JSONL, both layouts (wrapped
  {timestamp,type,payload} and the older flat items). shell/exec_command/local_shell_call become Bash with a command
  string; apply_patch becomes one Edit per file; server__tool becomes mcp__server__tool. Format checked against a
  fixture built from the documented shape, not a live file: if a real file parses to zero actions, look here first.
  `collectHistory` (v025cmd.ts) is the one reader for replay and wrapped; replay gained --agent and --codex-sessions.
- `saktum check --agent-files [dir]` (agentfiles.ts): agent instruction files, rules, commands, subagents, settings hooks
  and skills; reuses checkSkill (moved to skillcheck.ts, no Node imports, so web/build.mjs can bundle it for the
  website's /agent-files-check page). Saktum's own hook command is never a finding. Action input `agent-files: high`.
- AIUC-1 rows in the review pack's FRAMEWORKS.md (v024.ts frameworkMap): D003.1/.3/.4, E015.1/.2/.4, A008.5, B006.1,
  E006.1, C009.1. Wording rule: "evidence for", never "compliant" or "certified"; version-pinned to Q4 2026.
- Docs: OFFICE-HOURS.md (+ issue template), TEAM-ASSESSMENT.md. Academy lesson 20 ("wrapped"); course V = 0.25.0.
- Kit fixtures: codex-history/, agent-files-repo/ (planted problems; every address is .invalid or 203.0.113.x; never
  open a coding agent in that folder: its settings bypass permissions).
- 38 schemas (wrapped, agent-files-check; replay source now claude-code | codex | several). 373 tests, 84 Academy steps.
- After the YC result (12 Dec), launch hardening: wrapped says "since <day>" when history starts more than a week into the
  period (Claude Code keeps 30 days by default; the text output explains cleanupPeriodDays) instead of claiming the year;
  `wrapped --merge a.json b.json` makes a team card from counts-only JSON (mergeWrapped; a persona names the team only
  with a majority, else "A Mixed Crew"); string inputs over 64 KB are cut on parse (capInput) and a progress line goes
  to stderr over 50 sessions. Measured: 2.1 GB / 48,000 actions in about 8 s, fine under a 256 MB heap.
- Not changed by the release flow here: plugin/.mcp.json and plugin/.claude-plugin/plugin.json still say 0.24.0; bump
  them by hand when releasing (an automated edit of those files was blocked in the build session).

## v0.25.1 (13 Dec 2026): the installed command did not start

0.24.0 and 0.25.0 shipped `saktum-launcher.mjs` (the npm bin since v0.24) without `#!/usr/bin/env node`. npm's command
shims need that line: on Linux and macOS the file ran as a shell script, and on Windows saktum.cmd handed it to the .mjs
file association (Notepad), so `npx saktum` printed nothing. Tests ran from source and never ran the installed command.
Fixed in packages/cli/src/launcher.ts; scripts/smoke-install.mjs now packs the npm package, installs it into an empty
project and runs the command through npm's shim. It runs in CI on Linux, macOS and Windows (Node 22) and in
release.yml before `npm publish`. A unit test guards the first line. The release no longer reads NPM_TOKEN: publishing
is by npm Trusted Publishing only (the npmjs.com trusted publisher needs the "publish" permission; npm 12 created it
with "stage publish" only, which gave "OIDC permission denied for this action").

## v0.26.0 (14 Dec 2026): limits, pause, Codex and Gemini CLI in exposure (released straight from 0.25.0, includes 0.25.1)

- limits.ts (core, also in the lean entry for the hook): parseLimits (rules `limits:` list; tool pattern via textMatch,
  per_session and/or per_minute, over ask|deny), recentActions (PreToolUse receipts of this session that were not
  denied), limitDecision, pauseDecision. RepoRules.limits; mergeRules concatenates org and repo limits.
- hooks.ts decideHook: pause first (flag "paused"; the Claude Code, Cursor and generic outputs then enforce even in
  observe mode), then limits counted from logTail (last 1 MB) of the session's receipt log; only when receipts are kept.
- `saktum pilot pause [--deny] [--reason] [--repos]` writes .saktum/pause.json ({pause:"0.1", mode, at, by, reason});
  `saktum pilot resume` removes it. `by` is git user.name, else the OS user.
- Exposure: Gemini CLI (~/.gemini/settings.json and project; mcpServers with httpUrl) and Codex (~/.codex/config.toml
  and project) via parseCodexToml (scanconfig.ts): only [mcp_servers.*] tables (command, args incl. multi-line, env
  inline or sub-table, url, http_headers, enabled). Documented formats; still checked only against samples.
- `wrapped --open` opens the card (start / open / xdg-open; silent where impossible).
- Not built (formats undocumented, would fail in front of users): Cursor and Gemini CLI history for replay/wrapped.
- test/v026.test.ts (7 tests, including the real hook in a temporary repository for pause and limits).

## Rebaseline 23.0 (21 Dec 2026): plan of record
See BACKLOG.md "Rebaseline 23.0". Trust has three axes: Grade (deterministic, never bought), Assurance (L1 self-tested,
L2 independently reproduced, L3 accredited review, L4 continuous; computed from the ledger, never claimed) and Track
record (receipts, agent score). v0.27 Others can check (reproduce, invitations, computed assurance, tester
reputation), v0.28 Fair decisions (finding commit-reveal, disclosure clock, dispute panels, sponsored programmes as
labelled evidence), v0.29 Trust between companies (credits wording, two-company receipts, trust centre, network demo).
Saktum never holds, moves or pays out money. Change contracts first (reproduction, invitation, finding, panel).

## v0.27.0 (21 Dec 2026): trust others can check (all of Rebaseline 23.0: the planned v0.27, v0.28 and v0.29 in one release)
network.ts: compareResults (only checks the original decided are compared), buildReproduction (never by the original's
signer; active needs the owner's invitation), createInvitation/checkInvitation (safe-harbour TEMPLATE), createProgramme
(affectsGrade false and paidBy "sponsor, outside Saktum" enforced by checkNetworkStatement), commitFinding/revealFinding/
respondToFinding (only owners' responses count; 90-day disclosure; first commit wins), drawPanel (deterministic, seeded
by the commitment, reviewers with 10+ points independent of both sides), castVote (commit then reveal), tallyPanel/
decidePanel, createReview (L3 only for reviewers the reader accepts), assuranceFor (L1-L4), testerReputation,
trustProfile/trustProfileText. company.ts: cosignReceipt/cosignLog, compareReceiptLogs, checkUsageStatement,
disputeSummary, trustCentreData/trustCentreHtml. ledger.ts accepts network statements; `ledger pages` builds passports
from attestations only and shows computed assurance. market.ts: credits are closed-loop (chargeCall debits into
metered:<agreement>), template saktum-default-0.2 with billing. CLI v027cmd.ts; `demo --story network`; review-pack
--ledger adds TRUST-PROFILE.md; verify-pack accepts dispute and trust-centre packs; wallet topup --credits (--tokens
kept); usage --agreement checked in the action (so `usage check` works). The support demo server is named demo-support.
Contracts: 9 new (47). Academy week 5: lessons 21-23 (103 steps). Tests: v027.test.ts, v027cli.test.ts.

## v0.27.0 policy map (21 Dec 2026)
crosswalk.ts: osfi-e23 updated (1 May 2027, independent review, B-10), new us-states (Texas TRAIGA, California CCPA
risk assessments and ADMT, Colorado SB 26-189) and korea-ai-basic; EU note carries the 2026/1744 dates and Art. 50.
Every note says "checked 21 Dec 2026": recheck dates against the official texts before each release. Coverage is
"evidence for"; test/v09 and test/v027policy fail on "compliant". frameworkMap adds OSFI E-23 rows (independent review
only from a ledger: ReviewInputs.assurance). commits.ts: Made-with-agent trailer (the commit-msg hook adds it when an
agent co-author is named or CLAUDECODE=1; agentCoauthor reads it back), agentDisclosure, `saktum commits label`.
Site: /evidence-map#where (v027site.py), a dated table with links to official texts.

## v0.28.0 (29 Dec 2026): easy to adopt, and able to show who uses it
v028.ts + cli/v028cmd.ts. `start` (detectSide: MCP SDK in package.json/pyproject/go.mod = provider), `publish` (reuses
buildAttestation + the "Attest:" issue the ledger bot accepts; ownership is a recorded claim, the bot does not verify it
yet), `rules init --observe --from` (declarations: io.saktum/action, else MCP annotations; inferred tools are listed,
never put into rules; servers.approved is NOT filled from declarations), `rules suggest` (attributes hook receipts to the
exact pattern via the reason text; observe-mode asks are not approvals), `approvals report` (rubber-stamping: >=20
requests, >95% approved, median <5 s; approveAction now records approvedAt), `report --week`, `agents inventory`
(CSV defuses formulas), `supplier-pack` (writePack exported from v027cmd), `import sarif` (affectsGrade false),
`packs new/digest` (check ids: first segment letters only), `status --share`, `feedback`, `proxy --stated-reason`.
New check sec.schema.data-out (info: never lowers the grade); 32 checks. Fixed: verify-pack failed every pack written by
v0.27 commands (hash tag "sha256:"), and the Academy step matched "NOT intact"; `saktum verify` now accepts attestations.
Measurement without telemetry: docs/MEASURING.md, saktum-index check-in form and adoption rows. Item 20 (cookieless
website counts) waits on the founder.

