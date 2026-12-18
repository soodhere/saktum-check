# The MCP Trust Assessment: design-partner pilot runbook

**What it is:** a 4-week pilot that runs entirely in your environment. Nothing is sent to Saktum.
**First pilots are free design partnerships** (feedback, an approved quote, a reference).
**Effort:** about 2 hours a week of your team's time; 2-3 hours a week from Saktum (one 30-minute call, async help).

## Start in under 30 minutes (v0.24)

```bash
npx saktum pilot init --org "Acme" --repos ../api ../web     # org rules, rules and hooks in each repository, PILOT.md
npx saktum ui --repos ../api ../web --org-rules saktum-pilot/org-rules.yml
npx saktum pilot status --repos ../api ../web --org-rules saktum-pilot/org-rules.yml   # seven health checks
```

Rules start in **observe mode**: for the first week every decision is recorded, including what would have been blocked
("Would block" in the UI), and nothing is blocked. Then `npx saktum pilot enforce --repos ../api ../web --org-rules
saktum-pilot/org-rules.yml` switches everything to enforce. To catch commits made without the hooks, add the GitHub Action
with `commit-receipts: agent` to the pilot repositories.

If something goes wrong at any point, stop every agent in the pilot repositories at once, even during the observe week:
`npx saktum pilot pause --repos ../api ../web --reason "incident review"` (every action waits for a person; add
`--deny` to refuse instead), then `npx saktum pilot resume --repos ../api ../web`. Per-tool limits (`limits:` in the
rules) cap how often a tool may run per session or per minute.

`pilot status` checks: every repository has rules; they are enforced on a coding agent; git hooks are installed; no
repository is looser than the organisation; receipts exist and verify; agents were used in the last 7 days; at least
one machine's exposure was assessed.

## What you get (all available today)
1. An inventory of every MCP server your people use, with grades, risk tiers and costs.
2. Your policy, enforced as code; an allowlist for your MCP firewall or gateway; daily monitoring for silent changes.
3. One agent workflow governed (coding agents are ideal): mandates, approvals by link, signed receipts.
4. A board-ready assessment with a business case and evidence mapped to the EU AI Act, NIST AI RMF and ISO 42001.

## Week by week
| Week | You run | Saktum helps with | Output |
| --- | --- | --- | --- |
| 1 | `scripts/pilot/scan-config-*.{ps1,sh}` on pilot machines; `saktum fleet` | Kick-off; success criteria | Inventory |
| 2 | `saktum fleet --policy saktum-policy.yaml`; `saktum allowlist`; `examples/saktum-watch.yml` | Writing the policy; exceptions | Policy and monitoring |
| 3 | `saktum agent create --intent ...`; `saktum proxy ... -- saktum bridge https://...` for remote tools; `saktum approvals serve` | Mandates, bindings overrides, approvals | One governed workflow |
| 4 | `saktum agents scan --out agents.json`; `saktum receipts view`; `saktum assess --fleet inventory.json --agents-inventory agents.json` | Read-out to your sponsor | Assessment |

## Before you start
A design-partner agreement and mutual NDA (templates in `templates/`); a shared folder for inventory files; Node.js 20+
on pilot machines; one agent workflow to govern; your security review can use `SECURITY.md` and `docs/`.

## Honest scope
Saktum governs MCP tool calls of agents you run (local tools, and remote tools through the bridge). It does not yet
govern agents inside SaaS platforms (planned with the hosted gateway), offer SSO or a hosted console, or detect prompt
injection inside models (it contains a manipulated agent through its mandate).
