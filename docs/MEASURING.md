# How Saktum knows whether people use it (without telemetry)

Saktum sends nothing home. Every number on the open numbers page comes from public sources or from something a person
chose to send. Opt-in counts undercount; the page says so.

| Question | Signal | Where it comes from |
| --- | --- | --- |
| Do tool providers use it? | published passports, README badges, repositories using the GitHub Action, `saktum publish` submissions | the public ledger and GitHub code search |
| Do teams running agents use it? | public repositories with `.saktum/agents.yml` or the topic `saktum-rules` | GitHub search |
| Do they keep using it? | opt-in check-ins (`saktum status --share`): side, step reached, days active, receipts this week | a prefilled issue the person sends |
| Why do people stop? | stop reasons (`saktum feedback --stopped "..."`) | a prefilled issue the person sends |
| Is it worth paying for? | design-partner requests with willingness-to-pay answers; signed pilots or letters of intent | the design-partner form (a public issue; the private alternative is the website's contact form); signed pilots are counted by hand |
| How many people look? | website page views (only if the founder turns on cookieless website counts) | the website, never the product |

A check-in contains exactly what `saktum status --share` prints, and nothing else:

```json
{ "saktumCheckIn": "0.1", "version": "0.28.0", "side": "caller", "step": 3, "daysActive": 5, "receiptsThisWeek": 140, "rulesMode": "observe" }
```
