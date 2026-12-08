# Backlog (frozen plan: items enter a release only by replacing something of equal size or at a decision gate)

## Release plan after the PMF and competitive review (7 Dec 2026)

Theme for 0.22: **proof you can see, for the first customers.** Small, traction-first, and built for the two first customers (engineering teams with coding agents, security teams approving MCP). Rule from now on: once design partners start, what they ask for overrides this list.

**0.23.0 built 8 Dec 2026, released together with 0.22 (0.22 was never published).** 337 tests and 69 Academy steps pass. Done: saktum ui (live decisions, agents with an approval inbox and one-click block or revoke, the exposure map, the team view; --demo), the agent registry (verified vs self-registered mandated agents), the team view with organisation gaps, a receipts vault and a webhook line, cost next to risk (observed from Claude Code's transcript; dollars only from prices people give), model-change governance (signed approvals; hook and proxy), the detector in the proxy and gateway, saktum check --skill, signed agent blocks. Still open from the 0.23 list: pricing and charging for the Team plan (after IP clearance and design partners), verified vs self-registered MCP clients through OAuth dynamic client registration (provider side), the security-review pack, re-attestation with a 90-day badge, evaluating the Personal Agent Protocol, skills in the census, a Codex hook, model and cost for Cursor and other agents (check what their hooks provide).

**0.22.0 built 7 Dec 2026 (321 tests, 62 Academy steps pass).** Done: items 1 to 8, plus git hooks for every agent and person (pre-push, pre-commit; fail open), a generic JSON hook for any agent, organisation rules that merge with repository rules (only tighten), a detector plug-in for hooks (only tightens; moved forward from 0.23), and "--no-verify" asks. Not done, moved to 0.23: item 9 (cost next to risk; it needs tool definitions per agent, so it ships with the Team fleet view), Codex (no documented pre-action hook to target yet; covered by the git hooks and the generic hook meanwhile), and the detector in the proxy and gateway (hooks only in 0.22).

**0.22, must**
1. Browser-only exposure check on the website, drawn as an agent map with exposed parts in red and one headline ("3 of 7 parts exposed"); nothing uploaded. The strongest traction lever.
2. Exposure finds more: installed skills (flag those with scripts) and the "mixed trust" finding.
3. Package installs by coding agents: look-alike and known-vulnerability check (OSV, names and versions only), deny or ask per rules.
4. Unlisted-server warning in the hook, with a pre-filled maintainer request the person may send (demand pulls supply).
5. "The story" line at the top of the console and exposure report.
6. North star without telemetry: opt-in anonymous verified-call totals, and one row per flywheel loop on the open numbers page.

**0.22, should**
7. More coding agents for repository rules (Codex, Cursor and others, where each supports hooks).
8. Managed-settings templates so a company turns the hook on for every developer.
9. Cost next to risk in the console.

**0.23 (the first paid features, shaped by design partners)**
- Team plan MVP and fleet view: org rules on every repository and laptop, receipts vault, inventory, Slack.
- Console Agents registry and tool policy view; verified vs self-registered MCP clients.
- Security-review pack for AI vendors; check --skill.
- Detector plug-in (guardrail models as signals; rules decide; receipts record).
- Personal Agent Protocol support, if the evaluation says it is open and real.
- Re-attestation with an expiring badge; model-change governance.

**Later:** skills in the census; LLM-gateway plugin (LiteLLM, Envoy).

**Not product (after the YC deadline):**
- Website: the "Without Saktum / With Saktum" table, a threats-stopped strip, a data-boundary picture, a "Why we started" page (founder after IP clearance), and a numbers page (0.7 ms overhead, per-check accuracy).
- Content: a research post per census edition, buyer guides ("How to approve an MCP server"), and the detection-versus-authorisation essay.
- Read the Personal Agent Protocol specification; GitHub Marketplace listing; Show HN draft; discovery scripts.
- Pricing tests with design partners: annual platform fee plus one meter (verified agent calls, or governed agents per month); the paid evaluation is credited to year one.

## All items

| Date | Item | Source | Proposed release |
| --- | --- | --- | --- |
| Nov 2026 | Web Bot Auth identities for web agents | IETF draft, RFC 9421 | Saktum ID 2028 |
| Nov 2026 | Packs for skill and plugin packages | Ecosystem trend | After 1.0 |
| Nov 2026 | v0.8 eval design: step efficiency vs shortest path, duplicate calls, retry loops, cost and latency per case, OpenTelemetry + OpenInference traces, quarantined flaky cases, production failures and receipts feeding the golden set | Eval-first practice article | v0.8 |
| Nov 2026 | Compliance-automation TPRM platforms (Drata and similar) ingest Saktum passports as an evidence path | Drata agentic TPRM course | Verified / passport, Q4 2027 |
| Nov 2026 | Switch npm publishing to Trusted Publishing (OIDC) and delete NPM_TOKEN | Release setup | Next release |
| Nov 2026 | Measure memory and CPU on Windows | First Windows run | v0.2 or later |
| Dec 2026 | In-client warning: repository rules list approved MCP servers; the Claude Code hook asks before a tool from an unlisted server (rules init fills the list from the project's servers) | North star: browser warnings (the lock) | 0.22 |
| Dec 2026 | Browser-only exposure check: paste an MCP configuration on the website, findings computed in the page, nothing uploaded (exposure logic is pure TypeScript) | North star: Postman's ten-second first value | 0.22 |
| Dec 2026 | "Mixed trust" finding and warning: a governed agent that also loads ungoverned servers (exposure and hook) | North star: mixed-content warnings | 0.22 |
| Dec 2026 | Automated re-attestation in CI on every release, with a badge that expires after 90 days unless renewed | North star: Let's Encrypt automation and 90-day certificates | 0.23 (moved: PMF) |
| Dec 2026 | Managed-settings templates so an enterprise turns the Saktum hook on for every developer (verify what Claude Code managed settings allow) | North star: browsers enforcing by default | 0.22 |
| Dec 2026 | "The story" line at the top of the console and exposure report: one automatic sentence (for example "support-bot made 6 risky attempts; 1 is still waiting") | Competitive observation: agent-ops dashboards lead with one generated insight | 0.22 |
| Dec 2026 | Cost next to risk: per-agent cost (from context cost and roi) shown beside allowed, stopped and waiting counts in the console and receipts views | Competitive observation: agent-ops buyers start from cost per run | 0.22 |
| Dec 2026 | Model-change governance: when an agent's model is switched (for example to cut cost), require a signed approval and record it; flag model drift like prompt drift | Competitive observation: platforms now recommend cheaper models per agent; a swap changes behaviour | 0.23 |
| Dec 2026 | PMF: order 0.22 by the two first customers. Engineering teams first (managed-settings templates, in-client warning for unlisted servers, "the story" line); security teams second (browser-only exposure check, mixed trust, cost next to risk). Re-attestation with a 90-day badge moves to 0.23 (tool-maker pull follows buyer demand) | PMF review 6 Dec: beachhead is coding agents and MCP approvals | 0.22 |
| Dec 2026 | PMF: Team plan MVP, the first thing to charge for: one rules file shared across an organisation's repositories and a receipts vault that collects every repository's work receipts (GitHub App or Action artifacts), with a simple org page. Price it with the first design partners | PMF review 6 Dec: everything is free today, so willingness to pay is untested | 0.23 |
| Dec 2026 | PMF: measure pull without telemetry: design-partner requests, rules-badge repositories, exposure contributions and Action users, tracked weekly on the open numbers page; decide the 2027 focus from which of the two first customers pulls harder by end of January | PMF review 6 Dec | ongoing |
| Dec 2026 | Security-review pack: one command builds what a buyer's security review asks of an agent or MCP vendor (passport, packet, rules, sample receipts, framework mapping, questionnaire answers); mostly packages existing pieces; free and self-signed (L1), never affects census ranking | Customer profiling 6 Dec: AI vendors selling to enterprises (segment 3) | 0.23 |
| Dec 2026 | Go-to-market tasks (not product): list the Action on GitHub Marketplace; submit the Claude Code plugin where a directory exists (check first); draft one Show HN post; a 10-question discovery script per segment | Customer profiling 6 Dec | after YC deadline |
| Dec 2026 | Flywheel, demand pulls supply: when the in-client warning flags a server not on the approved list, offer a pre-filled maintainer request (saktum request; the person sends it or not, never auto-posted) so team demand reaches tool makers | Flywheel review 6 Dec: loop 2 needs buyers to ask | 0.22 |
| Dec 2026 | Flywheel, north star without telemetry: opt-in anonymous weekly totals of verified calls (receipts contribute, same model as exposure --contribute: counts only, a pre-filled issue the person submits or not) | Flywheel review 6 Dec: the north star is otherwise unmeasurable | 0.22 |
| Dec 2026 | Flywheel on the open numbers page (saktum-index): one row per loop: repositories with rules, passports, exposure contributions, contributed verified-call totals, with weekly history | Flywheel review 6 Dec | 0.22 |
| Dec 2026 | Skills in the exposure assessment: list installed agent skills (user and project skill folders, plugin bundles), flag skills that include scripts, and count them per client; passive, contents never output | Skills review 6 Dec: skills are a new supply chain (instructions and scripts run with the agent's permissions) | 0.22 |
| Dec 2026 | saktum check --skill <folder>: hidden instructions (reuse findHiddenInstruction), risky commands in scripts, secrets (findSecret), look-alike names (lookalikeOf), network and file capabilities; grade and fixes like servers | Skills review 6 Dec | 0.23 |
| Dec 2026 | Skills in the census: public skill repositories and marketplaces, aggregate findings only, never naming a skill negatively | Skills review 6 Dec | after 0.23 |
| Dec 2026 | More coding agents for repository rules: hooks or equivalents for Codex, Cursor and other agents (verify what each supports; same .saktum/agents.yml, same receipts) | Competitive read 7 Dec (Stacktrace covers Claude Code, Codex, Cursor, Devin) | 0.22 |
| Dec 2026 | Package installs by agents: when a coding agent runs npm/pip/cargo install, check names against look-alikes (lookalikeOf) and known vulnerabilities (OSV, names and versions only), deny or ask per rules | Competitive read 7 Dec | 0.22 |
| Dec 2026 | Team plan priority: the fleet view (org rules pushed to every repository and laptop, findings and inventory in one place, Slack) is what competitors charge for; keep it first in the paid roadmap | Competitive read 7 Dec | 0.23 |
| Dec 2026 | Meet LLM gateways where enterprises route traffic: a plugin or sidecar for LiteLLM or Envoy that writes Saktum receipts for tool calls passing through | Competitive read 7 Dec | after 0.23 |
| Dec 2026 | Website: a data-boundary picture (what stays on the machine, what never leaves) in How it works | Competitive read 7 Dec | after YC deadline |
| Dec 2026 | Console "Agents" registry: one row per agent with identity (verified chain vs self-registered), accountable owner, grants, last seen, block or revoke in one click; the same for tool policy (per-tool scope, ask first) | Competitive read 7 Dec (Stacktrace gateway: agent registry and tool policy screens) | 0.23 |
| Dec 2026 | Provider side: verify calling MCP clients registered through OAuth dynamic client registration against their claimed domain (reuse verifyDomain and lookalikeOf); show "self-registered" vs "verified" and let the operator block | Competitive read 7 Dec | 0.23 |
| Dec 2026 | Evaluate the "Personal Agent Protocol" (signed sessions and confirmed operations; cited by Stacktrace with Muse agents): read the spec, decide whether the gateway accepts its sessions and whether receipts record its confirmations; interoperate rather than compete | Competitive read 7 Dec | 0.23 (evaluate now, after YC deadline) |
| Dec 2026 | Website: a four-to-five-row "Without Saktum / With Saktum" table (who is calling: self-declared vs accountable chain; rules: in code vs one signed file every agent follows; risky actions: run immediately vs wait for a person; record: logs vs signed receipts anyone can verify; where it runs: a vendor vs your own infrastructure) | Competitive read 7 Dec (their Direct MCP vs gateway table) | after YC deadline |
| Dec 2026 | Exposure as a picture: draw each agent as a map (inputs, instructions, tools, data, outside, keys) with exposed parts in red and one headline ("3 of 7 parts exposed"); same view in the browser-only exposure check | Competitive read 7 Dec (Armorer detect view) | 0.22 |
| Dec 2026 | Website "threats stopped" strip mapping named attacks to the Saktum control and its receipt: poisoned file (hidden instruction quarantined), fake invoice (waits for the owner's signed approval), tampered tool (tool pinning flags the changed definition), stolen key (short-lived, revocable credentials in an accountable chain) | Competitive read 7 Dec (Armorer protect view) | after YC deadline |
| Dec 2026 | Detector plug-in: let any guardrail model (prompt-injection, PII or jailbreak classifiers, open or commercial) feed a signal into decisions; rules still decide and receipts record which detector said what. Saktum stays the deterministic, provable layer; detectors are inputs | Competitive read 7 Dec (Armorer benchmarks are ML detection) | 0.23 |
| Dec 2026 | Publish our own numbers like a benchmark page: governance overhead about 0.7 ms per call including the Ed25519 signature and receipt write (docs/BENCHMARKS.md, reproducible), hook latency, and per-check false-positive and false-negative rates from the corpus | Competitive read 7 Dec | after YC deadline |
| Dec 2026 | Rules and mandate gallery: forkable templates per stack; server providers publish their own recommended settings on their passports | North star: Postman collections and public API network | 0.23 |
| Dec 2026 | Saktum Studio: visual workbench to open an MCP server, see and call its tools, see risk, set rules by clicking, share with the team | North star: Postman's visual client | After funding |
| Dec 2026 | Independent L2 verification: Saktum re-checks and countersigns, as a certificate authority vouches for a site | North star: certificate authorities | After funding and IP clearance |
| Dec 2026 | Open trust-signal field in MCP server metadata that clients can read and display | North star: the lock in the browser bar | After IP clearance |
