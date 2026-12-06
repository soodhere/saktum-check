# Partner kit: run agent exposure assessments for your clients

For security consultancies, managed security providers and AI implementation firms. Saktum is open source; you can use
it with clients today at no cost. There are no paid partner terms yet.

## What you deliver

A one-page **agent exposure assessment** under your name, in an afternoon:

1. **Collect (15 minutes per team).** Each person runs one passive command. It reads agent configuration only; it starts
   nothing, calls nothing and sends nothing anywhere.
   ```
   npx saktum exposure --out <name>.json
   ```
2. **Merge and brand (5 minutes).**
   ```
   npx saktum exposure --merge *.json --anonymise --org "Client name" --brand "Your firm" --contact "you@yourfirm.example" --html client.html
   ```
   Open it in a browser and print to PDF. Credentials are counted, never collected; command lines are redacted.
3. **Walk through it (30 minutes).** Each finding has what it means and the fix. Typical first week:
   - risky servers behind governance: `npx saktum setup` per machine, or one gateway (`saktum gateway serve`);
   - repository rules for coding agents: `npx saktum rules init` in each repository;
   - credentials out of configuration files; versions pinned.
4. **Re-run after fixes** and show the change. Two reports, before and after, are the client's evidence.

## Going deeper (paid work is yours to scope)

| Step | Command | Gives the client |
| --- | --- | --- |
| Deep check of each server | `saktum scan-config --yes`, `saktum fleet` | Trust grades, context cost, duplicates, policy violations |
| Executive assessment | `saktum assess --fleet fleet.json` | Inventory, risk heat map, business case, framework evidence |
| Governance for one workflow | `saktum draft`, `saktum agent create`, `saktum proxy` or `gateway` | Mandates, approvals, signed receipts |
| Audit evidence | `saktum evidence --package`, `saktum evidence --grc` | Evidence package and control-mapped CSV for their GRC tool |

## Rules of the road

- Run passive checks on anything; run active checks only on servers the client owns, with permission.
- Never publish a client's findings, and never name a third-party server negatively in public.
- Saktum supports evidence; it never establishes compliance. Say so in your reports.
- Tell us what you learn (GitHub discussions or the contact on the website): the next releases are shaped by partners.

## What partners get from us

Early access to new releases, help on your first assessment, a listing on the partners page when you want one, and a
direct line for product requests. No fees, no exclusivity.
