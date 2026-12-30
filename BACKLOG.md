# Backlog (frozen plan: items enter a release only by replacing something of equal size or at a decision gate)

## Rebaseline 23.0 (21 Dec 2026): bring the trust network forward

**Why.** YC said no, so the plan no longer bends to a deadline: build a product that shows the whole idea working, for
investor meetings by early March. A review on 21 Dec found that the founding ideas (from earlier work on trust in
medical-device software: independent testers, fair consensus, trust that rises as others verify, agreements and
prepaid credits) were built as primitives in v0.8 (agreements, wallet, usage statements, bounty contract, the ledger
and its witnesses) and then pushed to 2028 by the traction pivot. They are the moat: almost every product in this
market, Saktum included until now, produces evidence its vendor or user signs about itself ("self-run, self-signed:
proves integrity, not independence"). The first question an auditor or a bank asks is "who checked it besides you?"
This rebaseline brings that answer forward to Q1 2027, without money.

**The trust model, three axes (one per question a buyer asks):**
- **Grade: how good is it?** Deterministic checks, the same formula for everyone. Never bought, never voted.
- **Assurance: who checked it besides the publisher?** L1 self-tested, L2 independently reproduced, L3 accredited
  review, L4 continuously verified (already in the result contract; only L1 was used). Trust rises as others verify:
  this is where independent testers, findings and sponsored testing count.
- **Track record: how has it behaved?** Receipts, the agent score and maturity (built).

**Rules that do not change:** Saktum never holds, moves or pays out money (no escrow, payouts, cash-out or token sales;
credits are prepaid and closed-loop); sponsored testing never changes the grade; findings are published after 90 days,
fixed or not; active tests only with the owner's signed invitation; tester terms and safe-harbour templates carry
"review with your lawyer" and public sponsored programmes wait for legal review; no telemetry; no naming servers
negatively; no prices or paid work before IP clearance.

**Built 21 Dec 2026 as v0.27.0: all three releases below in one** (398 tests, 103 Academy steps). The exit checks
(outside reproductions, a panel with outside participants, the investor demo from a clean machine) are now about people,
not code.

**Positioning: sell on the question, not the deadline.** AI rules keep moving: the EU's high-risk obligations moved from
August 2026 to 2 December 2027 (Regulation (EU) 2026/1744), Colorado replaced its 2024 law before it took effect, and
fines in South Korea are deferred. A pitch built on a deadline weakens each time one slips. The question buyers, banks
and auditors ask does not slip: **"who checked it besides you, and can you show the record?"** Lead with that; use the
laws as supporting evidence, dated, never as a scare. Where binding rules exist now or on a set date (EU AI Act, OSFI
E-23 from 1 May 2027, Texas TRAIGA, California's CCPA risk-assessment and ADMT rules, Colorado SB 26-189, South Korea's
AI Basic Act), say what Saktum's records give evidence for, never "compliant". Recheck every date before each release;
the site table carries a "checked" date. Canadian banks (OSFI E-23: inventory, independent review, monitoring, third
parties) are the clearest fit for the first pilots.

**Added in v0.27.0 from the policy map (21 Dec 2026):** crosswalks `osfi-e23` (updated: dates, independent review,
B-10), `us-states` and `korea-ai-basic`, and EU AI Act dates after 2026/1744 plus Article 50; OSFI E-23 rows in the
review pack's FRAMEWORKS.md (independent review shown only when a ledger proves it); a `Made-with-agent` label the
commit-msg hook adds to agent-made commits and `saktum commits label`, a disclosure for release notes; a dated "Where
your evidence applies" table on /evidence-map.

**Sell top-down, prove bottom-up (24 Dec 2026).** The buyer is the team that must answer for what agents do: model
risk, third-party risk and compliance, plus the companies selling agents and tools into banks. Open source is how a
new vendor passes procurement (runs inside, verifies without us, nothing to lock in), not the sales motion; developers
matter most on the network's supply side (testers, tool makers). The niche: the one check a platform cannot do on
itself, an independent, verifiable record across every vendor's agents and the third-party tools they call. Measure
conversations with risk teams and tool vendors, not stars. Channel partners whose business is independence
(model-validation and assurance firms) fit better than platform partners. Site changed the same day: home page leads
with risk teams and vendors selling to banks, "Why not the platforms?" on /compare, continuity answers in the
questionnaire, /pilot and /partners aimed at risk teams and assurance firms. Don't lead with the grade: "grading" sounds like a scanner, a crowded category that platforms will bundle. Lead with who checked and whether someone independent got the same result; any scanner's checks can run as a pack or be imported. /check now says so ("Not a scanner: a record of who checked"). **Approvals don't scale** (29 Dec 2026, from a large streaming company's published account of sandboxing agents): owner-written deny-by-default policies and approval prompts led to interrupted work and an ever-growing allowlist as people approved everything; they moved policy to the platform team, based on activity collected centrally. So lead with one set of rules run in observe mode first, approval only for actions that cannot be undone, and central ownership; position Saktum on top of in-house sandboxes, not instead of them. Home page and /compare changed the same day. **Observability tools are moving in** (29 Dec 2026): a large observability vendor now traces agents and MCP servers (who calls each tool, which fail, the agent's stated intent, captured by adding a field to tool schemas), with prompts, inputs and outputs held in its service. Strong for a team's own view and for tool makers; not signed, not verifiable by outsiders, and data leaves the company. Saktum's receipts already export with the OpenTelemetry GenAI and MCP attributes, so integrate rather than compete: "observability shows your team what happened; Saktum proves it to people without your login." /compare changed the same day. **Onboarding without gates** (29 Dec 2026): learned from a telecom operator's partner journey, where each manual gate (qualification call, NDA, joint testing, manual setup) exists because the operator cannot yet trust the partner. Replace each gate with evidence the partner produces, give value before asking for anything, let the declaration become the policy, and let trust grow with the record. Saktum has no gates, but has too many commands and two unconnected sides: /free#paths now shows three steps per side; v0.28 items 11 to 13 build the path. Traction to report: servers published, passports, badges in repositories (public counts; no telemetry). Next person to find: an advisor who has
sold to bank model-risk or third-party-risk teams.

**Built 29 Dec 2026 as v0.28.0: items 1 to 19** (411 tests, 115 Academy steps). Item 20 (cookieless website counts) waits on the founder's decision. Not done inside item 13: providers' recommended settings in `gallery`. Ownership in `publish` is a recorded claim; the index bot does not verify it yet (next).

**v0.28, final scope (reviewed 29 Dec 2026; one release, target Fri 29 Jan).** Theme: **easy to adopt, and
able to show who uses it and who would pay.** Items 1 to 13 come from the buyer-first review; 14 to 20 answer the two
questions every investor and the founder now ask: are people using it, and would they pay? Rules unchanged: no
telemetry (every signal is public or sent by the person), nothing posted on anyone's behalf, no prices published and
no paid work until IP is cleared, so "paying" is measured as stated intent and pilot commitments until then.

Build order: **11, 12, 13, 6** (adoption engine) with **14, 15** (counting it) in weeks 1 and 2; then **17, 18, 16, 19**
(value and paying intent), **8, 2, 1**; then **3, 4, 5, 7, 9, 10**. Item 20 waits on the founder's decision. If the date
slips, 9 and 10 move last; nothing is removed.

**Alongside v0.28 (not product, founder's time, about 30 minutes a day):** list the GitHub Action on the Marketplace
and the plugin in Claude Code's directory if not already listed; personally ask 20 MCP server authors to try
`saktum publish` once item 12 lands (one message each, never automated); post the "approvals don't scale" research
piece; the learning conversation with an agent-platform team; five discovery calls with model-risk or third-party-risk
people using a 10-question script; review the open numbers every Friday and write one line on what changed.

| # | Item | Builds on | Done when |
| --- | --- | --- | --- |
| 1 | **Model-inventory export for risk tools.** `saktum agents inventory --format csv` (and JSON): one row per agent and per tool it can reach, with the columns a model inventory asks for (owner, purpose, risk tier, data and systems reached, supplier, assurance level and date of the last independent review, monitoring: receipts since). Importable into a risk or GRC tool; a published contract. | `agents scan`, `fleet`, `assess`, `evidence --grc`, `assuranceFor` | A model-risk reviewer can import the CSV without editing it; Academy step; contract and tests |
| 2 | **Supplier evidence pack** for companies selling agents and tools into banks. `saktum supplier-pack`: grade, assurance with who reproduced it, findings history, trust-centre page, pre-answered security questionnaire and an index mapped to third-party-risk questions (OSFI B-10 headings), signed and verifiable offline. | `passport`, `trust-centre`, `review-pack`, `verify-pack` | One command from a clean machine; `verify-pack` accepts it; a vendor can hand it to a bank unchanged |
| 3 | **Other scanners' results as signed evidence.** `saktum import sarif <file>`: findings from any scanner that writes SARIF become a signed, hash-linked result with the scanner's name and version, the target's tool fingerprint and who ran it; they show on passports and in review packs as labelled evidence and never change the grade. Reproducible when the scanner is public: `saktum reproduce` reruns it and compares findings. Makes "any scanner's checks can feed Saktum" literally true: scanners become inputs, not competitors. | `check` results, `reproduce`, passports, `review-pack` | Two public scanners imported end to end; a second person reproduces one; contract and tests |
| 4 | **Writing your own check pack.** A short guide and `saktum packs new` (a starter pack with one check and its test), so a bank or an assurance firm can add its own policy or validation steps; packs carry a name, version and digest so reruns use the same checks. | `--packs`, `loadPackDir` | An outside reviewer writes a pack from the guide alone; Academy step |
| 5 | **Oversight that is real, not rubber-stamped.** `saktum approvals report`: from receipts, the approval rate, time to decide, share approved by one person, and actions approved repeatedly that could become a rule; flags rubber-stamping (for example, over 95% approved in under 5 seconds). Shown in review packs as evidence of human oversight (EU AI Act Art. 14 names over-reliance on automated output). | receipts, `receipts summary`, `review-pack` | Report on the demo's receipts; contract; a flagged and an unflagged example in tests |
| 6 | **Central rules from observed activity.** `saktum rules suggest --from <receipts>`: from what agents actually did in observe mode, a proposed rules file for the security team (deny what never happened and is risky, keep approval only for actions that cannot be undone), with the evidence for each line. Owners are not asked to write policy. | `rules` observe mode, `replay`, risk tiers | A suggested file from a week of demo receipts blocks nothing that happened and denies the risky actions that never did |
| 7 | **Receipts from existing sandboxes and proxies.** A guide and a small reference adapter so an in-house gateway, proxy or sandbox emits Saktum receipts (`receipts conform` passes), plus one worked example. Positioning: keep your sandbox; Saktum makes its record verifiable and checks the tools it lets through. | RECEIPTS-SPEC, `receipts conform` | A reference proxy's receipts pass `receipts conform` and verify offline |
| 8 | **Saktum in your observability tool.** Confirm `receipts export --otel` / `--endpoint` end to end in one commercial observability service and one open-source stack (traces appear with the OpenTelemetry GenAI and MCP attributes, decisions and approvals visible); fix any attribute gaps; a short guide page. Positioning: observability shows your team what happened; Saktum proves it to people without your login. | `receipts export`, interop.ts attributes | Screenshots of Saktum decisions in both tools; guide published; attribute names tested |
| 9 | **The agent's stated reason, in receipts (opt-in).** The gateway can ask agents for a short reason on each call (an optional input added to tool schemas, removed before the tool runs) and record it in the receipt next to the rule and decision, so "why did the agent do this?" is answerable. Off by default: it changes the inputs agents see and costs context; the reason is redacted like other inputs. | gateway, receipts, redact.ts | A receipt with a stated reason verifies offline; turning it off leaves schemas untouched; tests |
| 10 | **A check for tools that send data out.** Report, as a neutral fact, tool definitions that ask the agent for free-text reasons, conversation IDs or telemetry, and responses that carry them, so buyers see what an agent is asked to send and where. Informational: never lowers the grade on its own, never "bad". | security and agent-experience packs | Detected on a fixture that injects such a field; not raised on ordinary tools; documented |
| 11 | **One starting command.** `npx saktum start`: works out whether this is a tool provider (an MCP server in the repository) or a team running agents (agent settings on the machine) and walks the three steps of that side, as on /free#paths, with plain next steps. Includes `rules init --observe`, so starting in observe mode needs no file edit. | `check`, `bindings`, `manifest`, `replay`, `exposure`, `rules init` | From a clean machine, each side reaches its third step without reading docs; Academy step |
| 12 | **Publish your passport in one step.** `saktum publish`: proves ownership (domain, repository file or signed key), signs the check result and the tool declarations, and opens a prefilled submission to the public index for the owner to send (Saktum never posts on anyone's behalf); prints the README badge. Per-server census results stay private: only owners publish. | `org verify-domain`, `manifest create`, `attest`, the index issue form, GitHub Action | A new server goes from check to published passport and badge in under 15 minutes |
| 13 | **Providers' declarations become callers' defaults.** `rules init`, `exposure` and the gateway read each tool's declared effect (`_meta` bindings, signed manifests, published passports): approval suggested only for tools declared irreversible or moving money, everything else recorded; undeclared tools flagged, with `saktum request` offered: a prefilled note asking the maintainer to declare and publish (the person sends it or not). Providers' recommended settings appear in `gallery`. The link that makes the two sides a network. | `bindings`, `draft`, risk tiers, passports | A caller using two declared servers gets correct default rules with no edits; tests |
| 14 | **Count adoption in public, both sides.** The open numbers page adds: published passports, README badges and repositories using the GitHub Action (code search), `saktum publish` submissions, and a funnel row per side (tried, set up, published or enforcing). Weekly history; founder's own repositories excluded. | `scripts/adoption.mjs`, ledger, GitHub code search | The page shows provider and caller funnels with a baseline taken the week v0.28 ships |
| 15 | **Opt-in check-in after setup.** When `saktum start` finishes, and weekly from `saktum status --share`, offer a counts-only note (side, step reached, days active, receipts this week; no names, paths or code) as a prefilled submission the person sends or not, same model as `exposure --contribute`. Gives activation and week-4 retention without telemetry; the page says opt-in undercounts. | `exposure --contribute`, `rules status`, the index issue forms | Opt-in totals appear on the open numbers page; nothing is sent without a click |
| 16 | **Feedback and stop reasons.** `saktum feedback` opens a prefilled discussion (version, OS, last command, no paths). When someone switches rules off or removes the hooks, ask for one optional line of why, kept locally and offered as feedback: the reasons become the list of what to fix (learned from teams that kept coverage growing by collecting opt-out reasons). | `rules`, hooks, GitHub discussions | A stop reason can be given in one line; reasons are tallied in the weekly review |
| 17 | **A weekly value report people forward to their manager.** `saktum report --week`: risky actions stopped or held for approval, what agents did, tools checked and their grades, oversight health (from item 5) and what tool definitions cost (`roi`); a one-page HTML and a share card, counts only. The evidence that justifies a paid plan, made by the user's own machine. | `replay`, receipts, `roi`, `wrapped` card | A one-page report from demo receipts; nothing uploaded; Academy step |
| 18 | **Design-partner request with willingness to pay.** An issue form and a /pilot form: team size, agents and tools in use, what they would pay for (shared rules, receipts vault, gateway, supplier pack, support), who holds the budget, timeline, and four price-sensitivity questions (too cheap, a bargain, getting expensive, too expensive) answered without Saktum showing prices. Counted on the open numbers page (counts only). | `.github/ISSUE_TEMPLATE`, /pilot | Form live (a public issue, said plainly; the private route is the website's contact form); answers summarised monthly; count public |
| 19 | **Pilot agreement with a path to paying.** `docs/PILOT-AGREEMENT.md`: a four-week unpaid design-partner pilot, success criteria agreed up front, and a clause to discuss paid terms when they are met and IP is cleared; a one-page letter-of-intent template. Templates only, for review with a lawyer before use. | /enterprise design-partner terms | Template reviewed by a lawyer; used for the first pilot |
| 20 | **Decision for the founder: cookieless website counts.** Page views and clicks from /free#paths to each side's first command, with no cookies or personal data, on the website only; the product stays telemetry-free. Without it, the top of the funnel is unknown. | Vercel analytics or similar | Founder decides yes or no; if yes, the privacy page says what is counted |

**Releases (the 21 Dec plan; all three were built early as v0.27.0, kept for the record):**

| Release | Target | Theme | Scope | Exit check |
| --- | --- | --- | --- | --- |
| v0.27 | Fri 15 Jan | Others can check | 1. `saktum reproduce`: rerun the same pack version against the same target (tool fingerprint must match), per-check agree / disagree / inconclusive, signed reproduction attestation (new contract). Passive checks on any server; active only with an invitation. 2. Testing invitations: `saktum invite create / verify` (owner-signed scope, packs, sandbox endpoint, window, invited tester or open; safe-harbour template text). 3. Assurance computed, never claimed: L2 when a key independent of the publisher (not its key or organisation chain) reproduces every scored check within 30 days; disagreements shown. Passports, ledger pages, review pack and `verify` show Grade, Assurance and Track record. 4. Tester profiles and reputation computed from the ledger (confirmed reproductions; public, deterministic, no token). 5. The ledger bot accepts reproductions (issue form). 6. Site: "Check it yourself" page; roadmap; the platform demo marks what runs today. Carried: the agent-files report; Cursor and Gemini CLI replay if real files arrive. | 5 reproductions by people other than the founder; Academy lesson 21 passes |
| v0.28 | Fri 5 Feb | Fair decisions | 1. Findings with priority: `finding commit` (signed hash in the ledger) then `finding reveal`; the first valid commit wins; confirmed findings become regression tests. 2. Owner response (acknowledge or dispute, fix-by date) and the disclosure clock (published after 90 days by the ledger bot). 3. Dispute panels: `panel open / vote / reveal / decide`; reviewers with reputation, independent of both parties; votes committed then revealed; signed majority decision anyone can verify offline. 4. Sponsored testing programmes: the bounty contract becomes a programme contract (invitation plus reward terms paid by the sponsor outside Saktum; affectsGrade false); passports show it as labelled evidence. 5. Reputation counts findings and panel service. | One full finding, dispute, panel and decision run with 5 outside participants (a labelled exercise is fine) |
| v0.29 | Fri 5 Mar | Trust between companies (from 2028) | 1. Market layer refresh: "tokens" become prepaid credits in output and docs (flags keep aliases); agreements v0.2 (billing invoiced by the provider from signed usage statements; platform take none). 2. Receipts signed by both companies (MCP and A2A) and `dispute pack` for a disagreement. 3. `saktum trust-centre`: a static page per company (passports with assurance, agreements in force, anchored receipts, findings history). 4. `saktum demo --story network`: the platform demo's ten chapters run as real commands, end to end. | The 10-minute investor demo runs from a clean machine |

**Traction during the build (lower dose, about 30 minutes a day):** the holiday launch kit as written (Show HN for
wrapped only once 0.26.0 is on npm). New headline number for the open numbers page: **independent reproductions by
people other than the founder**, the trust network's first metric. Invite census contributors, security researchers
and office-hours teams to reproduce a result.

**Gate (replaces the 31 Jan gate): Fri 6 Mar, investor-ready.** The network demo runs (done in v0.27.0); 10+
reproductions by 5+ outside people; 5+ design-partner conversations; 1 pilot agreed. Added 29 Dec, from v0.28's
numbers: 10+ passports published by outside providers, 20+ public repositories with rules or the Action, 15+ opt-in
check-ins with 5+ still active in week 4, 5+ design-partner requests with willingness-to-pay answers, and 1 signed
pilot agreement or letter of intent. Decide: raise a pre-seed or keep building, and make the
co-founder search about go-to-market.

**Moved out:** "certification" leaves "Not planned" (Saktum still certifies nothing and sells no insurance; L3 means an
accredited third party's review, recorded). "Trust between companies" moves from 2028 to v0.29. **Open question:**
confirm who owns documents or code from the earlier medical-device startup before reusing any (ideas alone are fine).

## Rebaseline 22.0 (10 Dec 2026): the evidence layer for coding agents

**Why.** v0.24.0 shipped on 10 Dec. A review of the agent-security market the same day (endpoint agent-security
vendors, SaaS-security vendors moving into agent runtime control, and a certification standard for agents backed by
audits and insurance) changed three things:
1. **Buyers now have a written bar for coding agents.** The AIUC-1 standard's Q3 2026 update added coding-agent controls:
   secrets (A008), secure patterns in generated code (B010), and scanning agent hooks, skills and rules files for prompt
   injection (B006.3). Its tool-call controls (D003) and logging controls (E015, including cryptographic integrity in
   E015.4) describe what Saktum receipts already are. The question auditors ask is "does the agent do what the policy
   says, and can you prove it?" Saktum produces that evidence on the developer's machine; certifiers and GRC tools
   consume it. We are the evidence layer, not a certifier and not a GRC tool.
2. **A free assessment is the expected way in.** Others run theirs for you and need IT, an identity provider or an
   endpoint-management push, and take one to two days. Ours already exists (`exposure --out` per machine, then
   `--merge`): the team runs it themselves in about 10 minutes and nothing leaves their machines. Say so plainly.
3. **Breadth of agents is table stakes.** Others list ten or more coding agents. Saktum's rules cover Claude Code,
   Cursor, git and a generic hook; `replay` reads Claude Code only.

**Positioning (site and README):** "Prove your coding agents did only what your policy allows." Lead with replay, then
rules, receipts and the evidence map.

**Traction first (added 10 Dec, same day).** Features alone do not make a business. Baseline on 8 Dec: 2 stars, no
public repositories with rules, every opt-in loop at zero; npm downloads are mostly mirrors and scanners. Until the
31 Jan gate, half the time goes to distribution, and features are chosen for whether they bring the next user. The
goals are published on the open numbers page: 300 stars, 20 public repositories with rules, 25 teams helped in rules
office hours, 10 design-partner conversations, 3 pilots. No new enterprise, A2A or marketplace features until then
unless a design partner asks.

**v0.25 scope, growth first. Built 10-11 Dec 2026 (372 tests, 83 Academy steps pass); release with the launch:**
1. **`saktum wrapped`.** A year-in-review card from local Claude Code and Codex history: actions, busiest day, models,
   tokens, top commands, what the rules would have stopped. Counts only, no paths or secrets, nothing uploaded; saves
   PNG and HTML locally and prints share text that ends with the command. Built on replay.
2. **Replay for Codex CLI** (wrapped needs it; confirm the session format first).
3. **Agent files check, CLI and browser.** `saktum check --agent-files [dir]` for CLAUDE.md, AGENTS.md, Cursor rules,
   Copilot instructions, hook commands and skills (hidden instructions, invisible characters, pipe-to-shell, outbound
   URLs, secrets; reuses `check --skill`), and the same check on the website, computed in the page. Covers AIUC-1 B006.3.
4. **Public research on agent instruction files** (saktum-index): aggregate shares from public repositories, never
   naming one; published as a census-style report.
5. **AIUC-1 in the review pack** (`FRAMEWORKS.md`, evidence item IDs, version-pinned; "evidence for", never "compliant"),
   and `docs/TEAM-ASSESSMENT.md` (the self-run assessment) and `docs/OFFICE-HOURS.md` (send a counts-only replay
   summary, get a tuned rules file back).

**Moved to v0.26 unless a partner asks:** per-tool limits in rules and `pilot pause` / `resume`. Also from the build: confirm the Codex session format against a real file from a user (the parser reads two layouts).

**v0.26 (built 14 Dec, released straight from 0.25.0):** per-tool limits and `pilot pause` / `resume`; exposure for Codex and Gemini CLI; `wrapped --open`; the 0.25.1 install fix. **Still open for January:** replay for Gemini CLI and Cursor (needs real history files from users: formats are undocumented); the open exit
checks (Windows pass, grading 3 public agent cards, a timed pilot set-up).

**Not planned:** public risk scores for every server in the ecosystem (aggregate census only; never name servers
negatively), identity-provider graphs, browser data-loss prevention, Saktum-issued certification or insurance, and contributions
to standards before IP clearance.

**Decision gate unchanged (31 Jan):** 20+ repositories and 3 pilots means bottom-up works; under 10 and no inbound
pilot means enterprise-first with a sales co-founder.

| Sprint | Dates | Release | Goal | Exit check |
| --- | --- | --- | --- | --- |
| 0 | 8-15 Dec | v0.24 (done 10 Dec), v0.25 | YC submission (11 Dec); site leads with proof; v0.25 built | Site live; v0.25 Academy passes |
| 1 | 16-27 Dec | v0.25.x | First public launch: wrapped on Show HN and communities; awesome lists; Marketplace | 100 stars; 5 office-hours teams |
| 2 | 28 Dec-10 Jan | v0.26 | Research launch on public agent files; more agents in replay | 200 stars; 10 public repositories with rules |
| 3 | 11-24 Jan | v0.26.x | Pilots running; evidence packs handed to a real security review | 3 pilots; 1 review pack used in a real review |

## Sprint plan (Rebaseline 20.0, 8 Dec 2026; superseded by 22.0 above)

Two-week sprints, a release at the end of each, exit checks measured. Full plan, phases and architecture review: plan doc, tab "Rebaseline 20.0 (8 Dec)".

**Rebaseline 21.0 (10 Dec 2026): bottom-up first.** Enterprise sales is one channel, not the first. The first users are
engineering teams already using coding agents, reached through the product: `saktum replay` (built into v0.24) shows what
an agent already did before anything is installed, then `rules init`, git hooks and commit receipts, then pilots.
Measured without telemetry: npm downloads, GitHub traffic, public repositories with `.saktum/agents.yml` or the
`saktum-rules` topic, workflows using `commit-receipts:`, and pilots. Decision on 31 Jan: 20+ repositories and 3 pilots
means bottom-up works; under 10 and no inbound pilot means enterprise-first with a sales co-founder.
Next candidates, only if the funnel asks: replay for Cursor and Codex histories; `replay --suggest` (rules tuned to what
replay found); a counts-only HTML replay card.

**Status 8 Dec 2026:** Sprints 1 to 3 were built early and ship together as **v0.24.0** (hook about 51 ms; incremental verification; 34 schemas; evidence store interface; `check --agent-card` and `a2a-proxy --verify-card`; re-attestation; `review-pack`; `pilot init` and `pilot status`). Still open from the exit checks: Windows pass, grading 3 real public agent cards, a timed pilot set-up with a real team. From here, design partners set the order.

**v0.25 candidates (8 Dec 2026, from a review of the governance market). All folded into v0.24.0 the same day, except the listings (founder step) and the plain-English/risk-score/firewall items left out on purpose:**
1. **Bypass, answered and caught.** A plain "What if someone bypasses Saktum?" answer on /trust and /pilot (hooks are cooperative; what catches a bypass). A CI check that fails a pull request whose agent-made commits (co-author trailers) have no matching signed receipts.
2. **Observe first.** `pilot init` writes rules in `mode: observe`; PILOT.md adds a week of observing, then `enforce`.
3. **Framework mapping in the review pack.** Evidence mapped to NIST AI RMF, ISO/IEC 42001 and the EU AI Act, labelled as alignment, not certification.
4. **Named SIEM routes.** Document OpenTelemetry to Splunk and Datadog; direct Splunk HEC and CEF output only if a partner asks.
5. **A CycloneDX SBOM** attached to every release.
6. **Proof, not only enforcement, on the site.** Say in one line why a signed receipt differs from a hash-chained log in a vendor's database: anyone can verify it offline, without trusting Saktum. Publish the in-process decision time next to the 51 ms hook time.
7. **Interoperability you can check.** Run the official A2A conformance tests (TCK) through `a2a-proxy` and publish the result with the method; list which MCP spec versions `check` and the proxy support.
8. **Listings (not product):** the Saktum MCP server on Glama and awesome-mcp-servers.
Not planned unless a partner asks: policy in plain English, per-agent risk scores, prompt firewalls, LLM routing and spend control.

| Sprint | Dates | Release | Goal | Exit check |
| --- | --- | --- | --- | --- |
| 0 | 8-13 Dec | none | YC submission week | Application and demo video submitted |
| 1 | 14-27 Dec | v0.24 | Fast and solid: lean hook path, incremental verification, tail-read append, perf budgets in CI, code by domain (step 1), Trusted Publishing, Windows pass | Hook < 80 ms median; UI refresh < 1 s at 50,000 receipts; append time flat; reference unchanged except version |
| 2 | 28 Dec-10 Jan | v0.25 | Identity both ways (check --agent-card, proxy setting, census share); a schema for every format; evidence store interface (file backend) | 3 public agent cards graded by reading only; every format schema-checked in tests |
| 3 | 11-24 Jan | v0.26 | Design-partner ready: security-review pack, re-attestation badge, design-partner kit | New team pilot set up in < 30 min from the kit (timed) |

Measured on 8 Dec (v0.23.0 bundle): hook 217 ms median per action; verification about 340 us per receipt (10,000 receipts 3.5 s, 50,000 17 s), and the UI re-verifies every log each refresh; each receipt append reads the whole log.

## Release plan after the PMF and competitive review (7 Dec 2026)

Theme for 0.22: **proof you can see, for the first customers.** Small, traction-first, and built for the two first customers (engineering teams with coding agents, security teams approving MCP). Rule from now on: once design partners start, what they ask for overrides this list.

**0.24, candidate: verify an agent's claimed identity before talking to it (added 8 Dec 2026).** Prompted by public reports that open agent registries accept agents claiming bank and payment brands without proof (the caller-ID mistake again). Saktum already makes its own agents' identity accountable (mandates, operator countersignature, verified vs self-registered in the UI); this adds the other direction.
- `saktum check --agent-card <url or file>`: is the card served from the domain the brand claims (well-known path, TLS), is it signed and does the signature verify, does the agent's name or provider imitate a known brand (the transposition-aware look-alike check already used for packages and MCP servers, with a small list of payment, banking and major platform brands), and is the provider field consistent with the serving domain. Passive: fetch and read only. Grade and findings with fixes, like check --skill.
- Proxy and gateway: optional `agents.verify_cards: ask | deny` so an A2A call to an agent whose card fails these checks goes to a person or is refused; the result goes in the receipt.
- Census (aggregate only): the share of agent cards in public registries that claim a well-known brand without a matching domain or signature. Totals and method only; never list or name individual entries (rule: never name servers or agents negatively).
- Interview line: "Registries accept unverified names today. Saktum makes identity verified by default: a mandate countersigned by the operator, every action signed, and a check of the other side's card before talking to it."
- Before building: confirm the current A2A agent card fields and signing (spec changes often), and which public registries allow passive reads.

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
| Nov 2026 | Compliance-automation TPRM platforms ingest Saktum passports as an evidence path | Public agentic TPRM course | Verified / passport, Q4 2027 |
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
| Dec 2026 | AIUC-1 evidence map in the review pack (evidence item IDs per Saktum file, version-pinned; "evidence for", not "compliant") | Market review 10 Dec: certification standard added coding-agent controls in Q3 2026 | 0.25 |
| Dec 2026 | `check --agent-files`: hidden instructions, invisible characters, pipe-to-shell, outbound URLs and secrets in CLAUDE.md, AGENTS.md, Cursor rules, Copilot instructions, hook commands and skills | Market review 10 Dec: AIUC-1 B006.3; free skill scanners are a common way in | 0.25 |
| Dec 2026 | Per-tool limits in rules and `pilot pause` / `resume` | Market review 10 Dec: AIUC-1 D003.2; a one-action stop is a common ask | 0.25 |
| Dec 2026 | Replay for Codex CLI, then Gemini CLI and Cursor; exposure for the same clients | Market review 10 Dec: others cover ten or more coding agents | 0.25 (Codex), 0.26 |
| Dec 2026 | Team assessment kit: self-run in about 10 minutes, counts-only summary, nothing uploaded; position against vendor-run assessments that need IT access and days | Market review 10 Dec | 0.25 |
| Dec 2026 | Agent files check in the browser on the website (computed in the page, nothing uploaded) | Market review 10 Dec: hosted scanners ask for uploads | 0.26 |
| Dec 2026 | **Parked: publisher-sponsored independent testing.** A tool's publisher may sponsor outside testing of its own tool, in its own sandbox, to show buyers and callers it is good. Rules: the score formula is the same for everyone (a tool that never sponsors testing can reach the same grade through checks and fixes; no pay-to-rank); sponsored testing appears on the passport as a labelled fact (testers, findings, fixed, last tested, "sponsored by the publisher"); every finding is published after a fix window (for example 90 days), fixed or not; testers are paid per valid finding, never for a clean report; the publisher pays testers directly or through an existing bug-bounty platform, and Saktum never holds or moves the money and never pays in Saktum credits. Public name: "independent testing evidence". Needs legal review (tester terms, safe harbour) and IP clearance before any public mention. | Founder review, 18 Dec | After IP clearance and legal review |
