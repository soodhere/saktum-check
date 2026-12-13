# Architecture: where the code lives (v0.25)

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
| `replay.ts` | Reading coding-agent histories (Claude Code and Codex) and replaying each action against the rules |
| `wrapped.ts` | A year in review built on replay: counts only, an SVG card and an HTML page |
| `agentfiles.ts` | The agent files check (instructions, rules, settings hooks, skills); bundled for the website too |
| `skillcheck.ts` | Grading agent skills; text patterns only, no Node imports |
| `v024.ts` | Review pack (framework map), attestation validity and badge, pilot health, SIEM lines |
| `contracts.ts` | JSON Schemas for every format (36 in `contracts/`) |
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

## Built in v0.25 (Rebaseline 22.0)

| Change | Where | Notes |
| --- | --- | --- |
| AIUC-1 evidence map | `v024.ts` (`frameworkMap`; a move to `frameworks.ts` is still open) | One table per framework: item, what Saktum file supports it, how to check it. Version-pinned. |
| Agent files check | `agentfiles.ts`, `skillcheck.ts`, `web/agentfiles-entry.ts` | Finds CLAUDE.md, AGENTS.md, Cursor and Copilot rules, hook commands and skills; reuses `checkSkill` and `patterns.ts`. Pure: takes file texts, returns findings and a grade, so the same code is bundled for the website's in-page check (like `exposure-check.js`). |
| Wrapped | `wrapped.ts` (core) and `wrappedcmd.ts` (cli) | Built on `replayActions`: counts only, never paths or command text; renders an SVG card and an HTML page locally; share text is plain counts plus the command. Same schema rule: `wrapped.schema.json`. |
| Limits and pause (v0.26) | `rules.ts` | `limits:` per tool, counted per session from the receipt log tail (no new state file). Pause is a signed file next to the rules that turns every decision into ask. Kept off the lean hook path's hot loop: one extra stat call. |
| Replay adapters | `replay.ts`, `cli/v025cmd.ts` (`collectHistory`) | One parser per agent (`claude-code`, `codex`) producing the same `ReplayAction`; one reader for replay and wrapped. |
| Team assessment and office hours | `docs/TEAM-ASSESSMENT.md`, `docs/OFFICE-HOURS.md`, issue template | Docs only. |

Design rules unchanged: no network calls in testkit-core, no telemetry, the hook stays under its budgets, every new
output format gets a JSON Schema.
