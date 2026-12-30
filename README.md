# Saktum Check

**AI agent governance you can prove, starting with the coding agents already in your repo.** One rules file that
Claude Code, Cursor and git all follow; risky actions wait for a person's yes; every decision gets a signed receipt
anyone can verify offline. And trust that others can check: anyone can rerun a tool's checks and sign what they saw,
findings are reported fairly, and companies sign the same receipts. Open source; it runs on your machine and uploads nothing.

**Start here, no setup: your coding agent's year, wrapped.**

```
npx saktum wrapped                  # a shareable card from Claude Code and Codex history: counts only, nothing uploaded
```

```
Your coding agent's 2026  (Claude Code: 11,204, Codex: 1,227)
  12,431 actions in 318 sessions, on 183 days (longest streak 21)
  Busiest day: 2026-10-14, 412 actions; busiest hour: 11pm
  Moments: 9 force pushes tried · 41 .env file reads and edits · 3 downloads piped into a shell
  Against Saktum's default rules: 57 would have been blocked, 388 would have needed a person's yes.
  Persona: The Night Shift. 38% of its actions came between 10pm and 6am.
```
_(an illustration; yours will differ)_

**Then see each action, and put rules on it:**

```
npx saktum replay                              # what the agent did in the last 30 days, checked against the rules
npx saktum check --agent-files .               # planted instructions, invisible text, risky hooks and secrets in CLAUDE.md, AGENTS.md, rules, skills
npx saktum rules init --cursor --git-hooks     # Claude Code and Cursor hooks, git hooks and a signed receipt on every commit
npx saktum ui                                  # every agent, decision and receipt in one place
```

Want help writing the rules? [Rules office hours](docs/OFFICE-HOURS.md): send the counts-only `replay --markdown`
summary, get a rules file tuned to your team back, free. Running it across a team: [docs/TEAM-ASSESSMENT.md](docs/TEAM-ASSESSMENT.md).

**Test an MCP server** (two grades, a fix for each finding, and a signed result):

```
npx saktum check -- npx -y @your/mcp-server          # a local server
npx saktum check https://your-server.example/mcp     # a remote server (sign-in checks run without a token)
```

Your own environment variables are never passed to the server.

## Learn it: Saktum Academy

A free five-week course with a practice kit: [saktum.vercel.app/learn](https://saktum.vercel.app/learn). Twenty-three short lessons
cover every part of Saktum, and every command in the course is run automatically before each release.

## Get going in ten minutes, and show it (v0.28)

**One command to start.** `npx saktum start` works out which side you are on and walks your three steps.

| You build MCP servers and tools | You run AI agents |
| --- | --- |
| `npx saktum check --key publisher.json --out result.json -- <server>`: a grade and a fix for each finding | `npx saktum replay`: what your agent already did |
| Declare what each tool does (`io.saktum/action` or MCP annotations), sign it: `saktum manifest create` | `npx saktum exposure`: what your agents can reach |
| `npx saktum publish result.json --ownership repo:<owner>/<repo>`: the attestation, a README badge, and a prefilled submission to the public index that you send yourself | `npx saktum rules init --observe --from <providers' declarations>`: rules that block nothing yet, with approval only for tools declared irreversible, moving money or sending messages |

**Rules from evidence, not guesswork.** After a week in observe mode, `saktum rules suggest` says which rules to
enforce (they stopped nothing the work needed), which to review, which ask so often that people stop reading, and which
risky ones nobody needed (deny them). `saktum approvals report` shows whether oversight is real: approval rate, time to
decide, who approves, and rubber-stamping flagged.

**A page people forward.** `saktum report --week`: what agents did, what was stopped or held for a person, tools checked,
oversight health. Counts only, made on your machine.

**For risk teams and suppliers.** `saktum agents inventory --format csv`: a model inventory in the columns a risk tool
imports (owner, purpose, risk tier, reach, supplier, last independent review, monitoring). `saktum supplier-pack`: one
signed bundle for a bank's supplier review, verified with `saktum verify-pack`.

**Plays with what you have.** `saktum import sarif`: another scanner's results as signed, labelled evidence (never part of
the grade). `saktum packs new`: your own checks. `examples/receipts-adapter/`: emit Saktum receipts from your own gateway
or sandbox (`docs/SANDBOX-RECEIPTS.md`). OpenTelemetry export with GenAI and MCP attributes (`docs/OBSERVABILITY.md`).
`saktum proxy --stated-reason` records the agent's own reason for each call (opt-in). A new information-only check lists
what tools ask agents to send.

**Knowing whether it is used, without telemetry.** `saktum status --share` (an opt-in, counts-only check-in you send or
not), `saktum feedback` and `--stopped` reasons, a design-partner form with willingness-to-pay questions, and public
counts of passports, badges and Action users on the open numbers page (`docs/MEASURING.md`). Pilot and letter-of-intent
templates: `docs/PILOT-AGREEMENT.md` (review with a lawyer).

## Trust others can check (v0.27)

Every product in this market, Saktum until now included, produces evidence its own vendor or user signs. The first
question a buyer or auditor asks is "who checked it besides you?" v0.27 answers it, without money changing hands
through Saktum. Trust now has three axes:

- **Grade: how good is it?** Deterministic checks, the same formula for everyone. Never bought, never voted.
- **Assurance: who checked it besides the publisher?** L1 self-tested, L2 independently reproduced, L3 accredited
  review, L4 continuously verified. Computed from the public ledger, never claimed.
- **Track record: how has it behaved?** Signed, chained receipts.

```
npx saktum reproduce their-report.json -- npx -y @their/mcp-server   # rerun the same checks, sign what you saw
npx saktum assurance their-report.json                               # Grade, Assurance and Track record
npx saktum tester profile                                            # your public reputation (no token, no money)
npx saktum demo --story network                                      # the whole network, end to end, in a minute
```

- **Reproduce and assurance.** A reproduction compares your rerun with the publisher's signed result check by check
  (same tools fingerprint, same packs). An independent reproduction in the last 30 days, with no open disagreement,
  makes it L2; an accredited reviewer you accept makes it L3. Passports, the review pack (`--ledger`) and
  `saktum assurance` show it. A publisher cannot reproduce itself.
- **Invitations.** Active checks call tools, so they need the owner's signed invitation (`saktum invite create`):
  sandbox, testers, window. Its safe-harbour text is a template to review with a lawyer.
- **Findings, fairly.** `saktum finding commit` publishes only a signed digest (the first valid commit wins);
  the owner acknowledges or disputes; every finding is published after 90 days, fixed or not (`finding due`).
- **Dispute panels.** Reviewers are drawn deterministically from reputable testers independent of both sides; each
  commits a vote, then reveals it; anyone recounts the decision (`saktum panel tally`).
- **Sponsored testing.** A publisher may sponsor testing of its own tool (`saktum programme create`) and pays rewards
  itself, outside Saktum. It appears on the passport as labelled evidence and never changes the grade.
- **Trust between companies.** Receipts signed by both companies (`saktum receipts cosign` and `compare`), usage
  statements checked against your own receipts (`saktum usage check`), a dispute pack (`saktum dispute pack`) and a
  company trust centre (`saktum trust-centre`). Prepaid credits are closed-loop: the provider invoices from the
  signed usage statement; Saktum never holds or moves money and takes no cut.
- **Where the evidence applies.** Crosswalks for the EU AI Act (dates after Regulation (EU) 2026/1744), OSFI E-23
  (Canada, from 1 May 2027), the US state laws (Texas TRAIGA, California's CCPA risk-assessment and ADMT rules,
  Colorado SB 26-189) and South Korea's AI Basic Act: `saktum evidence --framework osfi-e23` (or `us-states`,
  `korea-ai-basic`). Evidence for, never "compliant"; dates checked 21 Dec 2026. The review pack adds OSFI E-23 rows.
- **Agent-made work, labelled.** The commit-msg hook adds `Made-with-agent: <agent>` to commits an agent made, next
  to the signed receipt; `saktum commits label v1..v2 --out AI-DISCLOSURE.md` writes a plain disclosure for release
  notes or a pull request.

## Limits and a one-command stop, and more agents in the assessment (v0.26)

```bash
saktum pilot pause --reason "incident review"     # every agent action here waits for a person (or --deny refuses it), also in observe mode
saktum pilot resume                               # agents follow the rules again
saktum exposure                                   # now also reads Codex (~/.codex/config.toml) and Gemini CLI (~/.gemini/settings.json)
saktum wrapped --open                             # opens the card in your browser
```

```yaml
# .saktum/agents.yml
limits:                                # how often a tool may run in one agent session or one minute; over: ask | deny
  - { tool: Bash, per_minute: 30, over: ask }
  - { tool: "mcp__*", per_session: 200, over: deny }
```

- **Limits** are counted from the session's own signed receipts, so there is nothing else to keep; actions that were
  refused do not count. Organisation and repository limits both apply.
- **Pause** is a file next to the rules (`.saktum/pause.json`) that every Saktum hook reads; each paused action still
  gets a receipt. Agents without the Saktum hook are not affected.
- **0.25.1 fix included:** the installed `saktum` command starts on every system (0.24.0 and 0.25.0 did not), and CI now
  installs the packed package and runs it on Linux, macOS and Windows before any release publishes.

## See it, check it, share it (v0.25)

```bash
npx saktum wrapped                                   # your coding agent's year: a card (SVG and HTML, PNG from the page) and share text
npx saktum wrapped --days 30 --agent codex           # any period, any one agent
npx saktum wrapped --json > me.json                  # counts only; collect one per person, then:
npx saktum wrapped --merge *.json                    # a team card
npx saktum replay --agent all                        # Claude Code and Codex history, checked against the rules
npx saktum check --agent-files . --fail-on high      # agent files in a repository; add --user for ~/.claude, ~/.codex, ~/.cursor
```

- **Wrapped:** a year in review made from the agents' own local history. Counts only by design: no project names, paths or
  file names, and commands only when they are well-known tools (git, npm, pytest...). It writes an SVG card and an HTML
  page (download a PNG, copy the share text); nothing is uploaded. If history starts late in the period (Claude Code keeps 30
  days by default), the card says "since" that day rather than claiming the whole year. `--merge` makes a team card
  from several people's `--json` files, reading only their counts.
- **Codex:** replay and wrapped read Codex CLI sessions (`~/.codex/sessions`) as well as Claude Code. Shell commands and
  patches are checked against the same rules.
- **Agent files check:** CLAUDE.md, AGENTS.md, GEMINI.md, Cursor, Windsurf and Cline rules, Copilot instructions, Claude
  Code commands and subagents, hook commands in agent settings, and skills: hidden instructions, invisible characters,
  download-and-run, secrets, throwaway or tunnelled hosts, disabled permission prompts and risky hooks. In CI: the
  Action's `agent-files: high` input. The same check runs in the browser at saktum.vercel.app/agent-files-check.
- **AIUC-1 in the review pack:** `FRAMEWORKS.md` maps the pack's evidence to AIUC-1 items (D003, E015, A008.5 and more),
  version-pinned. Evidence for, not certification.

## Fast, verifiable agent identity, and design-partner ready (v0.24)

```bash
npx saktum replay                                            # what your coding agent already did, checked against the rules
npx saktum check --agent-card https://agent.example.com      # is this A2A agent who it says it is?
npx saktum a2a-proxy --upstream https://agent.example.com --verify-card deny ...   # refuse calls to a peer whose card fails
npx saktum attest saktum-report.json --valid-days 90 --badge attestation.svg       # an attestation that lapses unless renewed
npx saktum attest-status attestation.json                    # days left; exit 1 once lapsed (for CI)
npx saktum review-pack saktum-report.json --org "Acme" --receipts .saktum/receipts --out review-pack
npx saktum verify-pack review-pack                           # every file matches the signed list
npx saktum pilot init --org "Acme" --repos ../api ../web     # a design-partner pilot in under 30 minutes
npx saktum pilot status --repos ../api ../web --org-rules saktum-pilot/org-rules.yml
npx saktum pilot enforce --repos ../api ../web --org-rules saktum-pilot/org-rules.yml   # after the observe week
npx saktum commits check origin/main..HEAD                    # agent commits that skipped the hooks fail
npx saktum receipts siem .saktum/receipts --format cef        # or splunk, ndjson
```

- **Replay:** `npx saktum replay` reads Claude Code's (and since v0.25 Codex's) local history and shows what the agent already did that the rules would have blocked or sent to a person, before you install anything. Commands are shown with secrets removed; `--markdown` gives counts only, to share.
- **Fast:** a rules decision takes about 0.03 ms once loaded (p99 under 0.1 ms); a hook call, including starting Node, takes about 60 ms, down from about 220 ms, because the hook now starts from a small launcher and a cache of parsed rules. Receipt logs verify incrementally (only new entries, with the verified part re-hashed to catch any edit), so the UI refreshes 50,000 receipts in about 0.3 s, and appending reads only the end of the log. CI fails if any of these budgets is exceeded.
- **check --agent-card:** fetches an A2A agent card (from `/.well-known/agent-card.json` or a file) and reports a card that claims a well-known brand from a domain that is not the brand's, look-alike names, http endpoints, a provider that does not match the domain, and missing or invalid signatures (JWS over the canonical card; keys from the header or a key set on the same domain). It grades the card A to F. Passive: one fetch, nothing is called.
- **A2A proxy, `--verify-card warn|deny`:** checks the peer's card first; warn records the result in every receipt, deny refuses every call if the card fails.
- **Every format has a JSON Schema:** 34 schemas in `contracts/`, all embedded and tested against documents the code produces.
- **Re-attestation:** attestations carry `validUntil` (90 days by default). The badge shows the days left (amber within 30 days, grey once lapsed); `attest-status` fails CI once lapsed. In the GitHub Action, `reattest: 90` signs a fresh attestation on every run (key from the `SAKTUM_ATTEST_KEY` secret) and `attestation-status:` checks a committed one.
- **Security-review pack:** for vendors selling an MCP server or agent to enterprises: the signed result and a fresh attestation, the security packet, `SECURITY-REVIEW.md` answering a buyer's questions from evidence only (anything a check cannot show is left for the vendor, never guessed), the evidence itself, and a signed list of every file with its hash.
- **Pilot kit:** `pilot init` writes organisation rules, adds rules and Claude Code, Cursor and git hooks to each pilot repository, and writes `PILOT.md` with the first 30 minutes and the weekly routine; `pilot status` runs seven health checks from the team view. Pilots **start in observe mode**: every decision is recorded, including what would have been blocked (shown as "Would block" in the UI), and nothing is blocked; after a week, `pilot enforce` switches the organisation and every repository to enforce.
- **Bypass shows up at merge time:** the hooks only run if they are left on. A new `commit-msg` git hook signs each commit's diff fingerprint (`git patch-id`, which survives a rebase) and adds a `Saktum-Receipt:` trailer. `saktum commits check <range>` (and the Action's `commit-receipts: agent` input on pull requests) fails a commit that names a coding agent as co-author but has no valid receipt: made with `--no-verify`, or changed after signing. `--require all` checks every commit; `--signers` limits whose signatures count.
- **Framework mapping:** the review pack adds `FRAMEWORKS.md`, mapping its evidence to NIST AI RMF 1.0, ISO/IEC 42001:2023 (Annex A) and the EU AI Act (Articles 12, 14, 15, 26). It is alignment, not certification; references without evidence are left for the vendor.
- **SIEM:** `saktum receipts siem` writes receipts as CEF (ArcSight, QRadar, Sentinel), Splunk HTTP Event Collector JSON or NDJSON (Datadog, Elastic), with no argument values; OpenTelemetry export (`receipts export`) remains for collectors.
- **SBOM:** every release has a CycloneDX SBOM of exactly what is bundled, with licences, signed with Sigstore.
- **A2A 1.0:** the A2A proxy now serves the peer's agent card pointing at itself (other transports removed, so nothing goes around it), passes A2A headers through and streams replies. Through the proxy, the official A2A conformance kit passes 87 of 88 JSON-RPC tests on its sample agent; the one failure is the sample agent's own (method and numbers: `docs/INTEROPERABILITY.md`). The card check reads A2A 1.0 cards (`supportedInterfaces`).
- **Releases are published with npm Trusted Publishing** (no long-lived npm token), and the npm package now runs a small launcher first.
- Limits: the agent-card check covers A2A cards as published today; a key carried inside the card proves the card is unchanged, not who published it (reported as low). The review pack answers only what evidence shows; hosting, data handling, incident response and certifications stay with the vendor.

## The team view, a UI for every agent, and cost next to risk (v0.23)

```bash
npx saktum ui --demo                 # the local UI with sample data and a simulated agent (your files untouched)
npx saktum ui                        # the same for this repository and machine: live decisions, agents, exposure, team
npx saktum agents                    # the registry: identity, last seen, actions, cost and risk for every agent
npx saktum agents block cursor --by "Asha" --reason "pilot on Claude Code only"   # signed; every action refused
npx saktum team --repos ../payments ../web --org-rules org.yml   # repositories, machines and what to close
npx saktum model approve claude-opus-4-1 --by "Asha"              # a signed approval for a model change
npx saktum check --skill ~/.claude/skills/some-skill              # grade an agent skill before you install it
```

- **saktum ui:** one local page (127.0.0.1, an access token, nothing hosted) with four views: live decisions as they happen, the agents with an approval inbox and one-click block or revoke, this machine's exposure map, and the team view. `--demo` runs sample repositories, gateway agents and a simulated coding agent in a temporary folder, through the real hook.
- **Agent registry:** coding agents per repository, mandated agents behind the proxy or gateway (verified when the operator countersigned the mandate, self-registered otherwise), and MCP clients on each machine, with owner, permissions, models, last seen, actions, cost and risk.
- **Team view:** every repository's rules, hooks, actions, cost and receipt integrity; each machine's exposure; and a list of what to close, including where a repository is looser than the organisation's rules. `team vault` collects every repository's verified receipt logs into one folder; `--webhook` posts the one-line story to Slack or Teams.
- **Models and cost, observed:** the Claude Code hook reads the model and token counts from the session's own transcript on the developer's machine (never the conversation's content). The model goes into each receipt; `models.approved` makes a session on another model ask first until someone signs `saktum model approve`; a Stop hook signs the session's token use as a Usage receipt. Dollars only with prices you give in `cost.prices` (Saktum never invents a price). For agents behind the proxy, `--model` checks the model against the one bound into the mandate.
- **Block an agent:** `agents block` refuses everything a coding agent tries in the repository (signed, in `.saktum/blocked.json`); for a mandated agent it revokes the mandate.
- **check --skill:** hidden instructions (including invisible characters and comments), scripts that download and run code, read credential files, send environment variables out or make themselves persistent, credentials in the files, look-alike package installs, and what the skill can reach. Static: nothing runs.
- **Detectors in the proxy and gateway:** `--detector <command>` now works there too; a flag sends the call to a person or refuses it, and can never allow more.
- Limits: model and cost are read from Claude Code only, for now (not yet from Cursor or other agents); cost is as accurate as the prices you give; the registry shows what receipts, mandates and configurations on disk say.

## Every coding agent, the whole company, and proof you can see (v0.22)

```bash
npx saktum rules init --cursor --git-hooks      # rules for Claude Code and Cursor, plus git hooks for everyone
npx saktum rules check "pip install reqeusts"   # ASK: looks like the popular PyPI package "requests"
npx saktum rules managed --os macos --org-rules /etc/saktum/agents.yml   # turn the hook on for every developer
npx saktum exposure                             # now with installed skills, mixed trust and an agent map
npx saktum receipts contribute .saktum/receipts # anonymous count of verified agent calls (you choose to submit)
```

- **Package installs by agents:** `npm`, `pnpm`, `yarn`, `bun`, `pip`, `uv`, `poetry`, `pipx`, `cargo`, `gem` and `go` installs are read from commands; names that imitate popular packages (swapped letters count as one typo) ask first. Optional `packages.osv: on` checks exact versions against the public OSV database (names and versions only).
- **Approved MCP servers:** `rules init` lists the project's servers; tools from any other server ask first, with a pointer to `saktum request`.
- **Every agent:** Cursor hooks (`hook cursor`, beta; no hook before file edits in Cursor), a generic JSON hook for any agent (`hook generic`, exit 2 on deny), and git hooks (`hook git pre-push|pre-commit`) that refuse force pushes to protected branches and commits adding credentials, for every agent and person. Git hooks fail open with a warning if saktum cannot run.
- **The whole company:** organisation rules (`--org-rules` or `SAKTUM_ORG_RULES`) merged with each repository's (merging only tightens), and `rules managed` prints Claude Code managed settings for device management.
- **Exposure you can see:** each agent drawn as seven parts with exposed ones in red and one headline ("3 of 6 parts exposed"), a one-line story, installed skills (hidden instructions, scripts), and governed-next-to-ungoverned servers. `--receipts <folders>` adds coding-agent activity per repository to the merged report. The same check runs in the browser at [saktum.vercel.app/exposure-check](https://saktum.vercel.app/exposure-check) (nothing uploaded).
- **Detectors as signals:** `--detector <command>` lets any guardrail model flag an action; it can only tighten, and the flag is in the receipt.
- **The north star, opt-in:** `receipts contribute` prints anonymous totals of verified calls as a pre-filled issue for the public count.

## Free, in one minute (v0.21)

**See what your agents can reach.** A passive exposure assessment: it reads agent configuration (Claude Desktop, Claude Code,
Cursor, VS Code, Windsurf), starts nothing and calls nothing, and writes a one-page report for your security lead.

```
npx saktum exposure --html exposure.html                       # this machine
npx saktum exposure --out laptop-1.json                        # on each machine, then:
npx saktum exposure --merge *.json --anonymise --org "Acme" --html acme.html
```

It flags servers that can run commands, move money, send messages or read private data with nothing checking them; one
agent able to read private data, read untrusted content and send data out; credentials stored in configuration (counted,
never shown); look-alike package names; servers that update themselves; plain-HTTP remotes; and coding agents running
without prompts. Partners can add `--brand "Your firm"` to run assessments for clients. Compare with others: `--contribute` prints a pre-filled
GitHub issue with anonymous totals (counts only) for the public [State of agent exposure](https://soodhere.github.io/saktum-index/exposure/);
nothing is shared unless you submit it.

**Rules for coding agents, shared by the whole team.** One file in the repository, checked before every action:

```
npx saktum rules init            # writes .saktum/agents.yml and adds the Claude Code hook to .claude/settings.json
npx saktum rules status          # proves the hook runs and blocks a test force push
npx saktum rules check "git push --force origin main"     # DENY, and the rule that decided
```

Defaults block force pushes, wiping folders, dropping tables, piping downloads into a shell, edits to CI workflows,
reading `.env` files and actions that carry credentials; they ask before pushes, publishes, deploys and recursive
deletes. Rules only tighten: they block or ask, never allow more than the agent's own settings. `mode: observe`
records what would have been blocked without blocking. Shell checks are pattern checks, not a sandbox. Test files may hold
realistic fake keys (`secrets_except`). **If the hook cannot run, Claude Code allows the action**: `rules init` uses an
installed saktum when it finds one (about 0.2 s per action, works offline), otherwise npx; `rules status` shows which and
whether it works. `npx saktum rules badge` gives a README badge and the topic that lists the repository on the public
[open numbers](https://soodhere.github.io/saktum-index/adoption/) page.

**Show reviewers what the agent did.** Every decision is signed, one file per agent session in `.saktum/receipts/`
(unique names, so branches never conflict). After an approved action runs, a second receipt records that it ran. For a
pull request:

```
npx saktum receipts pr-summary .saktum/receipts              # Markdown: actions, blocked, asked (and approved), integrity
npx saktum receipts bundle .saktum/receipts --out saktum-work.json   # one signed file to attach
```

In CI, `receipts: .saktum/receipts` on the Action verifies the log and puts the summary in the job summary; it
fails if a receipt was changed. `rules: "true"` validates the rules file.

**Ask maintainers for what agents need.** `npx saktum request -- <start command>` prints a polite issue with the exact
annotations to add. Saktum never posts anything; you read it and decide.

**Evidence for audit tools.** `npx saktum evidence --grc controls.csv` writes one row per control (SOC 2, ISO/IEC 27001
and 42001, NIST AI RMF, EU AI Act and more) for import into a GRC tool. It supports evidence; it never claims compliance.

## Run it centrally (v0.20)

- **Self-hosted gateway:** `saktum gateway serve --config gateway.json` gives one governed HTTP endpoint
  (`/mcp/<server>`, JSON-RPC over HTTP) for many agents and servers. Register agents with `saktum gateway add-agent`
  (the token is shown once; only its hash is stored). Each agent keeps its own mandate, approvals and signed receipts.
- **Safe rollout:** `saktum policy simulate --receipts r.jsonl --mandate proposed.json [--cedar p.cedar]` replays past
  calls and shows what would be blocked, need approval, or newly be allowed (argument-level rules are not replayed:
  receipts keep digests, not values).
- **Least privilege from real usage:** run in observe mode, then `saktum policy learn` signs a mandate allowing only the
  tools actually used.
- **Your identity provider:** `proxy --idp-token <jwt> --idp-jwks <file|url> [--idp-issuer --idp-audience --idp-require-group]`
  verifies a standard OIDC token (for example from Okta or Entra; not yet confirmed with each provider); receipts name the
  user; calls are refused if the token or group isn't accepted. The token is checked when the proxy starts.
- **Approvals where people work:** `proxy --notify-webhook <url>` posts each approval request, with the exact action, to
  Slack or any webhook that accepts `{ text }` (for Teams or email, point it at your own workflow or relay).
- **Assurance:** parsers of untrusted input (Cedar, SQL and Kubernetes facets, receipts, tokens) are fuzz-tested.

## One-command setup (v0.19)

- **`saktum setup`** finds the MCP servers your client already uses (Claude Desktop, Claude Code, Cursor, VS Code), asks three
  questions, creates keys and a mandate from what the tools actually do, and rewires the client through Saktum, keeping a
  backup. Reading stays free; anything that changes data waits for your approval. `--dry-run` shows the change;
  `saktum setup --undo <config>` restores the original.
- **Console:** an access token by default, and one approval inbox across agents (`--approvals` and `--mandate`, repeatable).
- **Cedar:** `in [...]` lists, `like "pattern*"` and `.contains()` in conditions.
- **Quarantine on several signals:** `--quarantine 0.5,10,secrets=1,toxic=3`.
- **Signed A2A callers:** `saktum a2a-proxy --require-signed <did>` accepts only fresh, body-bound, unreplayed proofs;
  `--sign-outbound` signs what it forwards.
- **For auditors:** `saktum receipts csv receipts.jsonl` (each row carries its entry hash; the signed log stays the evidence).

## Evidence others can check (v0.18)

- **Honest outcomes with pinned trust:** `saktum receipts verify log.jsonl --trust trusted-keys.json` and `saktum verify-doc <file> --trust ...`
  report VERIFIED, INCOMPLETE (no trusted keys given), UNVERIFIABLE or TAMPERED, with distinct exit codes. A signature alone
  only proves "signed by this key".
- **TRACE records:** `saktum receipts trace-record log.jsonl --model provider/model --mandate m.json` emits a TRACE v0.2 Level 0
  Trust Record, verifiable with TRACE's reference library. The model must be declared; Saktum never invents it.
- **Counterparty countersignatures:** `saktum receipts countersign log.jsonl` and `receipts verify --require-countersign <did>`:
  the other party attests to the same history, narrowing the self-attestation gap (see [threat model](docs/THREAT-MODEL.md)).
- **OWASP Top 10 for Agentic Applications:** `saktum evidence --framework owasp-asi`, honestly scored (ASI04 supply chain covered).
- **Supply chain:** `saktum check` warns about look-alike MCP package names.
- **Runtime:** toxic-flow rules (`proxy --flows`), a circuit breaker that revokes the agent (`proxy --breaker n`), extra guard
  patterns (`--guard-patterns`), bounded bridge input (size cap, no compressed replies, 30 s deadline).
- **Evidence:** packages state what they prove and do not prove; `evidence --strict` fails CI on missing evidence.
- **Coding agents:** a Claude Code plugin (`/plugin marketplace add soodhere/saktum-check`, then `/plugin install saktum@saktum`);
  other clients add the MCP server `npx -y saktum mcp`. `saktum reference` prints every command for coding agents.
- **Quorum approvals:** `agent create --quorum <dids> --quorum-min 2`: high-risk actions need N distinct named approvers.
- **Decision records:** every receipt records the checks configured, in order, and which one decided (a decision bill of materials).
- **Bindings:** `agent create --model provider/model --prompt-file prompt.txt` signs the model identity and system-prompt hash into
  the mandate; `proxy --prompt-file` refuses calls on prompt drift; TRACE export reads the model from the mandate.
- **Trust score:** `saktum agent score receipts.jsonl` (0 to 1000 from the track record, decaying when idle; a summary, not a decision input).
- **Anchoring:** `saktum receipts anchor log.jsonl --ledger ledger.jsonl`, then `receipts verify --anchor ledger.jsonl`.
- **GitHub Action:** new inputs `draft`, `gate` and `evidence` (strict) alongside `check`.
- **Local console:** `saktum console --receipts r.jsonl --approvals ap.json --mandate m.json --key owner.json`: outcomes, KPIs,
  trust score, refusals and pending approvals (approve in one click), local only.
- **Cedar:** `proxy --cedar policies.cedar` evaluates a documented subset of Cedar (permit/forbid, principal/action/resource,
  when/unless on context attributes); forbid wins, and no permit means deny.
- **Destructive operations:** SQL (`DROP`, `TRUNCATE`, `DELETE`/`UPDATE` without `WHERE`, grants) and Kubernetes (delete, exec,
  production writes) in tool arguments ask a person first. Toxic flows can ask for approval instead of refusing (`"require": "approval"`).
- **Memory governance:** `saktum memory snapshot <path>` signs the agent's memory; `proxy --memory-snapshot --memory-path` refuses
  on drift or expiry; `saktum memory check`.
- **Quarantine:** `proxy --quarantine 0.5,10` revokes an agent when half its calls are refused (after ten).
- **Imported evidence:** `saktum ingest audit.jsonl --from agt` (or `--from otel`) signs another system's decisions as imported receipts.
- **Agent-to-agent:** `saktum a2a-proxy --upstream <peer> --allow-method message/send` governs A2A calls with signed receipts.
- [Benchmarks](docs/BENCHMARKS.md): about 0.7 ms per governed call. [Troubleshooting](docs/TROUBLESHOOTING.md). [Test coverage](docs/TEST-COVERAGE.md).

## Open receipts and starters (v0.17)

- **Receipt format, published:** [docs/RECEIPTS-SPEC.md](docs/RECEIPTS-SPEC.md). Any gateway or enforcement point can emit Saktum
  receipts; `saktum receipts conform receipts.jsonl` checks format, fields, signatures, sequence and the hash chain.
- **Starters:** [starters/](starters) puts Saktum's proxy in front of Claude Desktop, Cursor, VS Code and any client that
  launches a command. No code changes.

## Governance drafts (v0.16)

`saktum draft -- <server>` drafts governance for a server from what its tools declare and do: each tool's action class,
risk and data bindings with the evidence for each, a suggested autonomy (destructive and unclassified data-changing tools
always ask first), and blanks for the decisions only your team can make (owner, approval thresholds, allowed values).
Fill the blanks, then follow its `next_steps` to signed mandates and a signed policy. No code changes.

## Guardian-grade (v0.15)

Saktum is the deterministic, evidence-producing guardian for AI agents:
- **Permissions follow the person:** `proxy --on-behalf-of user.json`; the agent's effective permissions are the
  intersection of its own and the user's, and every receipt names the user.
- **Steer, don't stop:** every refusal carries machine-readable guidance (`_meta["io.saktum/guidance"]`: permitted tools
  and values, the rule, the approval to request, whether to retry). When the agent corrects course, its receipt is
  flagged `self-corrected`; `saktum kpi` reports self-corrections and escalations.
- **Signed, change-controlled policies:** `saktum policy sign` (repeat for a two-person rule), `saktum policy verify`;
  a signature file next to a policy is always verified, and `SAKTUM_POLICY_APPROVERS` / `SAKTUM_POLICY_MIN` require
  named approvers. Tampered or unsigned policies are refused.
- **Deployment gate:** `saktum agents scan --gate` fails CI when an agent lacks an accountable owner, an operator, a
  valid mandate or tier-appropriate controls.
- **Evidence package on demand:** `saktum evidence --package audit/ --receipts logs/*.jsonl --agents-dir agents/ --policy saktum-policy.yaml`.
- **Stop, then restart only with a human:** `saktum agent reinstate m.json --approver "Dana (CISO)" --evidence "INC-4411 fixed"`, signed
  by the owner or operator; until then the revocation holds, including in the receipt chain.
- **Enforcement you can show:** `saktum receipts enforcement receipts.jsonl` reports, per decision, that it was made before the action
  (by construction: the proxy forwards only after an allow).
- **Multi-agent:** `proxy --handoff-from <receipt>` records who handed the work over, and `saktum receipts trace` follows handoffs
  across agents' logs; `proxy --cluster cluster.json` enforces limits shared by several agents (for example a desk's daily refund total).

## Industry-ready governance (v0.14)

- **Resource-scoped credentials:** `identity issue --where legal.case_id=C-7731` limits an agent to the cases (or
  accounts, patients, tickets) it is assigned; scope can only narrow down the chain, and the proxy enforces it.
- **Required fields per action class:** a rule such as `{ "field": "legal.citation", "op": "present", "actions":
  ["communicate"] }` refuses client messages that cite no source.
- **Supervised autonomy:** `"review": { "sample": 0.2, "actions": ["change"] }` lets an agent act while a share of its
  actions is queued for human review (`saktum receipts review receipts.jsonl`).
- **Legal vocabulary** and `npx saktum demo --story legal`; see the legal-tech industry demo on the website.

## Close the nine gaps (v0.13)

Saktum now addresses all nine common agent security gaps at the tool layer: **task-scoped, short-lived agent
credentials** (`identity issue --minutes 30 --tools search,pay`) whose scope can only narrow down the chain, with a
**delegation-depth limit**; a **secret guard** that refuses calls carrying keys or tokens (never recording them); a
**result guard** that flags instructions aimed at the agent in tool results, or withholds them with
`--quarantine-results`; and **output digests** in every receipt. The evidence crosswalk adds **ISO/IEC 27001** and
Canada's **OSFI E-23** (and lists California SB 53 as not applicable). New story: `npx saktum demo --story support`.
Boundaries: issuing third-party API tokens belongs to the gateway; Saktum guards what passes through tools, not the
model's context.

## Trust you can verify (v0.12)

Saktum holds itself to the standard it asks of others. Revocations are signed and stick (receipt chain, optional remote
list); wallets and receipts are chained and signed, with checkpoints that detect deletion; approvals are single use,
per request and can require a **passkey**; proxies **pin tools** against rug pulls and **fail closed**; argument
digests are keyed; organisations **verify their domain**; keys can live in the OS keychain or any key service through an
external signer; the ledger records key rotations and revocations, with checkpoints and witnesses; canonical JSON is
RFC 8785-compatible. Releases are Sigstore-signed (`saktum self-verify`), actions are pinned, and CodeQL, Dependabot and
the OpenSSF Scorecard run on the repository. See [threat model v2](docs/THREAT-MODEL.md),
[security architecture](docs/SECURITY-ARCHITECTURE.md) and the [hardening guide](docs/HARDENING.md).

## Enterprise pilot-ready (v0.10)

- **Remote MCP servers:** `saktum proxy --mandate m.json --enforce -- saktum bridge https://host/mcp` governs a remote
  server exactly like a local one (headers forwarded, never logged).
- **Protected keys:** any key option accepts `env:VAR` or `keychain:NAME` (macOS Keychain, Linux Secret Service, Windows DPAPI).
- **Approvals by link:** `--approval-webhook` posts requests to Slack, Teams or an email relay; `saktum approvals serve`
  lets the owner approve exactly one action in a browser with their key.
- **Central receipts:** `saktum receipts view logs/*.jsonl` verifies and combines many agents' logs into one view.
- **Bindings override:** `--bindings bindings.json` tells Saktum what third-party tools' arguments mean.
- **Agent inventory:** `saktum agents scan` lists agents, owners, operators, autonomy, risk and maturity; `assess` includes it.
- **Security pack and pilot kit:** [SECURITY.md](SECURITY.md), [threat model](docs/THREAT-MODEL.md),
  [data flow](docs/DATA-FLOW.md), [vendor questionnaire](docs/VENDOR-QUESTIONNAIRE.md), [pilot runbook](docs/PILOT.md),
  device-management scripts in `scripts/pilot/`, agreement and NDA templates in `templates/`.

## Evidence for governance (v0.9)

Saktum is the agent-controls layer of AI governance: identity, least privilege, tool permissions, human oversight and
audit. `npx saktum evidence --framework all` maps its evidence to the **EU AI Act, NIST AI RMF, ISO/IEC 42001, the OWASP
Top 10 for LLM applications, DORA and NIS2, and GDPR and India's DPDP Act**, marking each obligation covered, partly
covered or not covered, with the commands that produce the evidence ([docs/EVIDENCE.md](docs/EVIDENCE.md)); the
executive assessment includes the summary. Saktum supports evidence; it never claims compliance. Also new: the
**coding-agent** demo story (`npx saktum demo --story coding`: its own repository only, production releases only after
your signed approval of exactly that release), the `deploy` action class and `code` vocabulary, and assurance shown in
words (self-tested, independently checked, certified).

## From trust to a marketplace (v0.8)

Every agent traceable to a person and an organisation (**identity chains**, with orphan detection); publishers sign
**manifests** and agents find tools **by intent** in a catalogue; providers and invokers sign **agreements** from a
default template plus specific terms; every call is **metered in prepaid tokens** (double-entry, no money handled), and
calls stop when credit runs out; **usage statements** and **KPIs** come from the signed receipts. Guide:
[docs/MARKETPLACE.md](docs/MARKETPLACE.md). Try: `npx saktum demo --story marketplace`.

## Agents that follow instructions (v0.7)

Mandates now carry **intent**: purpose, autonomy per action, rules, ranked preferences, substitution and upsell
policies, approval triggers, allowed counterparties and data sharing, written in domain terms (commerce, travel) and
enforced on any server through **semantic bindings**. Every receipt explains the decision: the rules checked, the
preferences matched or missed, and flags such as a sponsored option. Personal data goes only where the mandate allows;
confidential data only to the recipients named for its class; high-risk actions wait for the owner's signed approval
of exactly that action (`saktum agent approve`); the operator countersigns; `saktum agent revoke` stops an agent at
once; and every passport carries a track record.
Even if an agent is tricked by a hidden instruction, the mandate holds. Guide: [docs/MANDATES.md](docs/MANDATES.md).

## See it in 60 seconds

```
npx saktum demo
```

A grocery agent and a travel agent follow their owners' instructions: the usual brand matched; at most 2 of each item;
a substitute within 10% allowed but never for baby food; upgrades and fees ask first; a sponsored option flagged; a
two-stop or non-refundable fare blocked; a hidden instruction to buy gift cards and pay a stranger stopped; a passport
kept from a hotel partner; a confidential forecast kept from a partner agency; a $12,000 invoice paid only after your
signed approval of exactly that payment; and the stop button honoured. Every decision has a signed receipt with its reason, and each agent gets a
passport with its instructions in plain words. Also: `npx saktum demo --story autonomy` (notify, propose, act).

## Start here

| I want to… | Run |
| --- | --- |
| **Test an MCP server** | `npx saktum check -- npx -y some-mcp-server` (or `npx saktum check https://your-server/mcp`) |
| **Start a new MCP server** that earns top grades from the first commit | `npx saktum init my-server --lang ts` (or `--lang py`) |
| **Let my coding agent test and fix servers** | Claude Code: `claude mcp add saktum -- npx -y saktum mcp` · Cursor and VS Code: one-click buttons at [saktum.vercel.app](https://saktum.vercel.app) |
| **Check my whole agent set-up** (cost, duplicate tools, unvetted servers) | `npx saktum scan-config` |

| **Govern MCP use across my organisation** (inventory, policy as code, evidence) | See [docs/ENTERPRISE.md](docs/ENTERPRISE.md): `saktum fleet`, `--policy`, allowlists, security packets |

Everything else (CI, test cases, lint, diff, allowlists, attestations, security packets) is below.

## What you get

```
  GRADE F  (trust score 49, capped: a critical check failed)
  Grade F: 2 problems found (1 critical, 1 medium); 11 checks passed.
  Fix first (critical): found what looks like an AWS access key in tool upload_report.
  Agents spend about 142 tokens reading these tools on every turn, about $0.43 per 1,000 turns.

  agent-experience   100
  conformance        100
  security            61

✗ FAIL CRITICAL sec.secrets.exposed  No secrets in tool definitions or responses
    Found what looks like an AWS access key in tool upload_report. Anyone who can list tools or trigger an error can read it.
    Evidence: ess_key_id":{"type":"string","default":"AKIA…[redacted 16 chars]"}},"required":["nam
    Fix: Remove keys, tokens and passwords from descriptions, schemas, defaults, examples and error messages; load them from a secret store at runtime.
✗ FAIL MEDIUM sec.errors.leakage  Errors do not expose internals
    The error for an unknown tool exposes a JavaScript stack trace, which helps attackers map your internals.
    Evidence:     at handleCall (/home/deploy/acme-mcp/src/handlers.js:42:11)
```

**Two grades.** *Trust* covers conformance, sign-in and security; *agent readiness* covers whether agents can choose and
use your tools safely and cheaply (danger annotations, descriptions, context cost). Readiness never changes the trust
grade. Every report ends with **OWASP MCP Top 10 coverage**: which categories this run tested and which come later.

## Functional testing, performance and your own test cases

- **`--active`** (only against servers you own): Saktum calls your **read-only** tools with arguments generated from
  their schemas, validates results against any declared `outputSchema`, checks invalid arguments are rejected gracefully,
  confirms the server survives, and measures latency percentiles and behaviour at 1, 5 and 20 concurrent callers.
  Destructive tools are never called automatically; name others with `--call <tool>`.
- **Your test cases** (`saktum.tests.yaml`, guide in [docs/TESTS.md](docs/TESTS.md)): what your tools should actually
  return, run with `npx saktum test` locally and in CI.
- **Capability profile:** what your tools can do (run code, reach the network, touch files, change data, send messages,
  move money), declared or conservatively inferred, with a warning when private data, untrusted content and an outbound
  channel combine.
- **Trust card and scope:** every report says, dimension by dimension, what was tested, what was not, and why.
  `npx saktum checks` lists every check with the standard behind it ([docs/CHECKS.md](docs/CHECKS.md)).
- **Control:** `--ignore check.id="reason"` (shown in the report, not scored) and `--badge badge.svg` for your README.

## Permissions and risk (v0.6.1)

Grades say how well a server is built; the **risk tier** says how much care it needs: **R0** reads public information,
**R1** reads private data, **R2** changes data, **R3** irreversible actions or external messages, **R4** moves money or
runs code. Every report and passport shows both ("Trust A · Risk R4"), and policies can require evidence proportionate
to the tier (`maxRiskTier`).

Mandates carry real permissions, enforced by the proxy before each call: `--autonomy notify|propose|act`,
`--max checkout.amount=50`, `--allow-value checkout.currency=CAD`, `--approve-above amount=25`, `--daily-calls 20`,
`--daily-total amount=200`, disclosures (`--operator`, `--incentives`, `--data-use`), and no sub-delegation unless
`--allow-delegation`. Tools that move money are denied unless explicitly granted. Every receipt carries a reason code
(`ok-action`, `notify-only`, `approval-needed`, `over-cap`, `value-not-allowed`, `daily-limit`, `money-not-granted`).

## Govern what agents do: identity, mandates, signed receipts (preview)

Testing servers is half the story; the other half is **what agents actually do with them**. Give an agent its own
identity and a mandate you sign, put Saktum between the agent and a local MCP server, and every tool call gets a
**signed, hash-chained receipt**: which tools, how often, in what order, what was blocked.

```
npx saktum agent create --name "Billing assistant" --allow-tool get_invoice --allow-tool list_invoices   # did:key + signed mandate
npx saktum proxy --mandate agent-mandate.json --enforce -- npx -y billing-mcp-server                     # use in place of the server command
npx saktum receipts summary          # the path, not the answer: tools, order, retry storms, denials, destructive actions
npx saktum receipts verify           # every signature and the chain
```

Observe by default; `--enforce` blocks calls outside the mandate (including tools declared destructive, unless allowed),
with an honest error to the agent. Receipts follow Saktum's receipt contract and store arguments only as a digest.
Preview limits: local (stdio) servers; receipts are signed by the agent side (bilateral receipts, co-signed by the
server side, come with the Saktum gateway).

## Plugs into what you run, and pays for itself (v0.6)

| Command | What it does |
| --- | --- |
| `saktum watch saktum-allowlist.json` | Continuous monitoring: re-checks approved servers and alerts on changed tools, grade drops or unreachable servers (daily GitHub workflow: `examples/saktum-watch.yml`) |
| `saktum receipts export --otel receipts.otlp.json [--endpoint http://collector:4318]` | Agent receipts as OpenTelemetry traces, into your observability and security tools |
| `saktum attest saktum-report.json --vc` · `saktum vc verify file.vc.jwt` | Attestations as W3C Verifiable Credentials, issued by your did:key |
| `saktum roi --tokens-per-turn 32833 --agents 10` | What tool definitions cost a year and what fixes and passports save (assumptions shown); `assess` includes the business case |

## Passports: trust you can see

```
npx saktum passport -- npx -y your-mcp-server                                  # MCP Server Passport: identity, tools, trust, maturity
npx saktum passport --agent agent-mandate.json --receipts receipts.jsonl      # Agent Passport: mandate and the path of its calls
```

Every server recorded in the trust ledger gets a public passport page and a place in the
[passport gallery](https://soodhere.github.io/saktum-index/passports/).

## The trust ledger: Certificate Transparency for AI agent tools

Providers publish signed attestations to a **public, append-only, hash-chained ledger**; anyone can verify every
signature and the whole chain; firewalls, gateways and enterprises build allowlists from it.

```
npx saktum attest saktum-report.json --publish        # publish yours (opens a pre-filled issue; a bot verifies and records it)
npx saktum ledger verify                               # verify the public ledger: signatures and chain
npx saktum ledger find my-server                       # look a server up
npx saktum allowlist --from-ledger --trusted-signers signers.txt   # an allowlist for your MCP firewall
```

Entries are signed claims with their assurance level stated (L1 = self-tested); independent re-checks come later.

## Start right, and test while you build (shift left)

| Command | What it does |
| --- | --- |
| `saktum init my-server --lang ts` (or `py`) | A new MCP server that is trustworthy by default: an annotated example tool with an output schema, test cases, CI with Saktum Check and code scanning, and `AGENTS.md` rules for coding agents. Both templates earn trust A and agent readiness A out of the box |
| `saktum lint` | Static checks on tool registrations in your source (TypeScript and Python SDKs): missing annotations, weak descriptions, names model providers reject, with file and line (`--sarif` for editors and GitHub) |
| `saktum call <tool> --args '{...}' --save-test <id> -- <server>` | Call a tool, see the result, and save it as a test case in `saktum.tests.yaml` |
| `saktum check --watch -- <server>` | Re-run on every file change while you develop |

**For coding agents:** `skills/saktum-mcp-builder/` is a Claude Code skill (copy it into `~/.claude/skills/`), and
`agents/` holds an `AGENTS.md` section and Cursor rules, so the agents writing MCP servers follow the same practices.

## Use it from your coding agent (Saktum as an MCP server)

Add Saktum to Claude Desktop, Claude Code, Cursor or VS Code, and ask your agent to test and fix MCP servers:

```json
{ "mcpServers": { "saktum": { "command": "npx", "args": ["-y", "saktum", "mcp"] } } }
```

Try: *"Check the MCP server started by `node build/index.js` and fix anything below A."* ·
*"Suggest annotations for my server's tools in Python."* · *"Did my changes break anything compared with saktum.lock.json?"*

Tools: `check_server`, `suggest_annotations`, `diff_against_lock`, `generate_docs`, `explain_check`, `list_checks`.
Passive by default; local targets start on your machine; `active` only for servers you own. Saktum's own server earns
trust A and agent readiness A under its own checks.

## Check your whole agent set-up

`npx saktum scan-config` finds the MCP servers in Claude Desktop, Claude Code, Cursor and VS Code, asks before starting
them, and reports what they cost together every turn (and per month), duplicate and look-alike tools across servers,
servers not on your allowlist, and the weakest grades. Configured secrets are never printed.

## The provider toolkit

| Command | What it does |
| --- | --- |
| `saktum fix -- <server>` | Suggests danger annotations for every tool, as code to paste (`--format ts` or `py`), and flags annotations that contradict a tool's name |
| `saktum snapshot -- <server>` | Writes `saktum.lock.json`, a lock file of your tools |
| `saktum diff saktum.lock.json -- <server>` | Breaking changes (removed tools, new required fields, changed types), changes to review (descriptions, annotations: silent tool changes), additions, and the version bump they need; fails CI on breaking or risky changes |
| `saktum docs -- <server>` | A Markdown tools table and ready-to-paste configuration for Claude Desktop, Cursor and VS Code |
| `saktum allowlist reports/*.json` | An allowlist for MCP firewalls and gateways: only servers meeting your grades, each pinned to the exact tools that were checked (signatures verified first) |
| `saktum attest saktum-report.json` | A compact signed attestation (grades, maturity evidence, tool fingerprint) plus a README badge; anyone can check it with `saktum verify` |
| `saktum packet saktum-report.json` | A printable **security packet** for customers' security reviews, built from a verified signed result, with a section for your own statements (clearly marked as not verified) |

## In CI (GitHub Action)

```yaml
- uses: actions/checkout@v4
- uses: soodhere/saktum-check@v0.27.0
  with:
    target: "-- node build/index.js"     # or an https URL
    args: "--active --tests saktum.tests.yaml"   # optional; --active only for your own server
    fail-on: high
    sarif: "true"        # findings in GitHub's Security tab (add permissions: security-events: write)
    baseline: saktum-baseline.json   # optional: fail only on new findings
```

The report appears in the job summary; the signed result, HTML report and badge are saved as an artifact.

For repositories where coding agents work, no server is needed:

```yaml
- uses: soodhere/saktum-check@v0.27.0
  with:
    rules: "true"                          # .saktum/agents.yml is valid
    receipts: ".saktum/receipts"           # verified summary of the agent's work in the job summary
```

To keep a passport fresh, re-attest on every release (v0.24):

```yaml
- uses: soodhere/saktum-check@v0.27.0
  env: { SAKTUM_ATTEST_KEY: "${{ secrets.SAKTUM_ATTEST_KEY }}" }   # your signing key (JWK), as a secret
  with:
    target: "-- node build/index.js"
    reattest: "90"                          # a new attestation, valid 90 days, and its badge
# or, in a scheduled job: attestation-status: attestation.json   (fails once it has lapsed)
```

To catch agent commits made without the hooks (v0.24), on pull requests:

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }
- uses: soodhere/saktum-check@v0.27.0
  with: { commit-receipts: agent }          # or all: every commit needs a Saktum-Receipt trailer
```

## Test vectors for the MCP community

[`test-vectors/`](test-vectors/) holds known-good and known-bad servers with the expected verdict for every check, so any
MCP testing tool can validate itself against the same cases. Contributions welcome.

## What it checks

| Area | Checks |
| --- | --- |
| Conformance | Handshake, tool list, valid input schemas (draft-07, 2019-09, 2020-12), tool names, unknown-tool handling |
| Sign-in (remote servers) | HTTPS; 401 with a Bearer challenge pointing to resource metadata (RFC 9728); protected resource metadata; authorization server metadata with PKCE S256 (RFC 8414, RFC 7636); invalid tokens rejected (RFC 6750) |
| Security | Hidden instructions to the agent, invisible and bidirectional characters, terminal escape sequences, secrets in tools or errors (always redacted), stack traces and source paths in errors, Origin validation for local HTTP servers (DNS rebinding) |
| Agent experience | Danger annotations, description quality, context cost in tokens and dollars |
| Functional (`--active` or test cases) | Tools respond to valid arguments; results well-formed and matching their `outputSchema`; invalid arguments rejected gracefully; the server survives |
| Performance (never scored) | Start-up, latency percentiles, behaviour at 1, 5 and 20 concurrent callers, memory of the whole process tree |

Validated on real public MCP servers before every release ([docs/VALIDATION.md](docs/VALIDATION.md)), including active
runs, with no false failures. Each check cites the specification clause or OWASP item it verifies.

## Options

| Option | Use |
| --- | --- |
| `--env NAME=VALUE` | Give a local server what it needs to start (repeatable) |
| `--header "Authorization: Bearer <token>"` | Test a remote server's tools, not just its sign-in |
| `--html report.html` | Also write an HTML report |
| `--fail-on high` | Exit code for CI: fail on findings at or above this severity |
| `--price-per-mtok 3` | Your model's input price, for the cost estimate |
| `--active` | Extra checks that send more traffic. **Only against servers you own.** |

`npx saktum doctor -- <same target>` explains why a server will not start or connect.
`npx saktum verify saktum-report.json` checks a signed result.

## Feedback wanted

This is an early release, and **feedback shapes v0.2**. In two minutes:

- **Something looked wrong?** [Report a false positive](../../issues/new?template=false-positive.yml)
- **Something missing?** [Suggest a check](../../issues/new?template=missing-check.yml)
- **What should v0.2 do?** [Vote and comment](../../discussions)

Planned next: active checks for servers you own, sign-in registration and redirect checks, a lock file that catches
silent tool changes, a sandbox for untrusted servers, then CI (GitHub Action, SARIF) in January.

## Honest limits

Results are self-tested (assurance level L1): the signature proves the report was not changed after the run, not that it
was run independently. Findings describe the server at the time of the run and are not a guarantee of security. Static
checks can miss cleverly disguised attacks; a pass is evidence, not proof.

## Licence

Apache-2.0. Security issues: see [SECURITY.md](SECURITY.md).
