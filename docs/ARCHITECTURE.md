# Architecture: where the code lives (v0.24)

Saktum is one TypeScript monorepo with five packages. Since v0.24 the core is being split by domain, so each part of
the product can be found, tested and loaded on its own. The split is in progress: older release modules
(`v018.ts` to `v023.ts`) still hold code that will move into domain modules release by release; they re-export what
moved, so nothing that imports them breaks.

## Packages

| Package | What it does |
| --- | --- |
| `@saktum/testkit-core` | Checks, rules, receipts, mandates, exposure, agent cards, formats. No network or process code. |
| `@saktum/sign` | Ed25519 keys, signing (JWS with a `did:key` id), canonical JSON, key storage. |
| `@saktum/transports` | Talking to MCP servers: stdio, Streamable HTTP, SSE. |
| `@saktum/report` | Text, HTML, SARIF, badges and the security packet. |
| `saktum` (cli) | Commands, the proxy, gateway, UI, hooks. |

## Domains in testkit-core

| Module | Domain |
| --- | --- |
| `rules.ts` | Coding-agent rules: parsing, matching, decisions, Claude Code hook output |
| `receipts.ts` | Receipt chains, incremental verification |
| `exposure.ts` | What each agent client on a machine can reach |
| `agentcard.ts` | A2A agent cards: brand claims, look-alikes, signatures, grade |
| `commits.ts` | Commit receipts: the signed `Saktum-Receipt` trailer and the check for commits without one |
| `patterns.ts` | Shared patterns (hidden instructions) |
| `redact.ts` | Removing secrets from commands and URLs |
| `contracts.ts` | JSON Schemas for every format (34 in `contracts/`) |
| `version.ts` | The engine version (edit this when releasing) |
| `lean.ts` | The small set the coding-agent hook needs, loaded without the rest |

## The hook's fast path

Coding agents call `saktum hook ...` before every action, so that path is kept small:

1. `npm` runs `saktum-launcher.mjs` (about 330 KB), which handles `hook claude-code|cursor|generic` itself.
2. Everything else loads the full `saktum.mjs`.
3. Parsed rules are cached by a hash of the rules text and engine version.
4. A receipt is appended by reading only the end of the log.

A decision itself takes about 0.03 ms in process; almost all of a hook call is Node starting. CI fails if a hook call takes more than 200 ms (median), an in-process decision more than 2 ms (p99), or a log no longer verifies incrementally.

## Evidence storage

Receipt logs are read through one interface (`EvidenceStore` in `packages/cli/src/store.ts`): list, read, append,
last entry. Today the only store is files (`SAKTUM_STORE=files`). A database store for the team server will
implement the same interface, so commands do not change.

## Reading logs at scale

`readVerifiedLog` keeps each verified log in memory with a hash of the bytes already verified. On the next read it
re-hashes that prefix (any edit is caught), then verifies only the new entries. A line not yet ending in a newline is
ignored until it is complete.
