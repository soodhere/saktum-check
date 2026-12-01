---
name: saktum
description: Use when the user wants to check an MCP server's safety, draft governance for an agent's tools, put an agent behind a policy boundary, or verify signed receipts. Saktum needs no code changes.
---
# Saktum: trust for agents and the tools they call

Use the `saktum` MCP tools, or the CLI with `npx -y saktum`:

- **Check a server** before trusting it: `npx -y saktum check -- npx -y <package>` (warns about look-alike names).
- **Draft governance** from what its tools do: `npx -y saktum draft -- npx -y <package>`, then fill the blanks marked `null`.
- **Govern calls**: run the server behind `saktum proxy --mandate agent-mandate.json --enforce --receipts receipts.jsonl -- <server>`.
  A refusal carries guidance in `_meta["io.saktum/guidance"]`: follow it (permitted tools and values, or ask the user to approve) rather than retrying unchanged.
- **Prove what happened**: `npx -y saktum receipts verify receipts.jsonl --trust trusted-keys.json`.
  Report the outcome exactly: VERIFIED, INCOMPLETE (no trusted keys given), UNVERIFIABLE or TAMPERED. Never describe INCOMPLETE as verified.
- **Standards evidence**: `npx -y saktum receipts trace-record receipts.jsonl --model <provider/model> --mandate agent-mandate.json`.

Never invent a model identity, an approval, or a trusted key. Saktum governs only the calls that go through it.
