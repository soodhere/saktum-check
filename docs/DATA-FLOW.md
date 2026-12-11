# Data flow

Nothing leaves your environment unless you send it (for example to your own OpenTelemetry collector or webhook).

The local UI (`saktum ui`, v0.23) listens on 127.0.0.1 only and reads the same files; nothing it shows is sent anywhere. `saktum team --webhook` posts one summary line to the Slack or Teams webhook you give.

Two optional exceptions, both off unless you turn them on: package-name checks against the public OSV vulnerability database (`packages.osv: on` in `.saktum/agents.yml`; it receives package names and exact versions only), and contributions to the public counts, which are GitHub issues you open and submit yourself.

```mermaid
flowchart LR
  A[Agent] -->|MCP call| P[saktum proxy<br/>on your machine or server]
  P -->|decide: mandate, agreement,<br/>approvals, revocation| P
  P -->|allowed calls only| S[MCP server<br/>local, or remote via saktum bridge]
  P -->|signed receipt| R[(receipts file<br/>your folder)]
  P -.->|optional| O[your OpenTelemetry collector]
  P -.->|optional approval request| W[your Slack, Teams or email webhook]
  W -.-> H[owner approves in saktum approvals serve<br/>with their key]
  H -->|signed approval| AP[(approvals file)]
  AP --> P
```

| Data | Where it lives | Leaves your environment? |
| --- | --- | --- |
| Private keys | Owner-only files, environment variables, or the OS keychain | Never |
| Mandates, approvals, revocations, agreements | Local files you control | Only if you share them |
| Receipts | Local file (or shared folder you choose); argument digests, not values | Only to your collector, if configured |
| Tool arguments and results | Between the agent and the MCP server | Only to the MCP server you chose |
| Census and ledger | Public, published by Saktum | Contains no customer data |
| Parsed rules cache (v0.24) | `~/.saktum/cache/rules`, owner-only | Never |
| Agent cards and key sets (v0.24) | Fetched from the agent you name, read in memory | Only the request for the card itself (and its key set) |
| Review packs (v0.24) | A folder you choose: the signed result, attestation, packet, answers, any evidence you add | Only if you send it |
