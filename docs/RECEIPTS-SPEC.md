# Saktum receipt format 0.1

A receipt log records every decision a governance point (proxy, gateway or other enforcement point) makes about an
agent's tool call. Any implementation that writes logs in this format can be verified with Saktum's tools and checked
with `saktum receipts conform <file>`.

## The log
JSON Lines: one entry per line, in order.

| Field | Type | Meaning |
| --- | --- | --- |
| `seq` | integer | 1 for the first entry, then increasing by one |
| `receipt` | Receipt | the signed decision (below) |
| `result` | object | what happened after the decision: `status` (`ok`, `blocked`, `error` and others), `code` (the decision code, such as `approval-needed`), optional `outputDigest`, `flags` (for example `self-corrected`, `review-sampled`), `onBehalfOf`, `handoffFrom`, `cluster`, `metering`, `rationale` |
| `prevHash` | string | `entryHash` of the previous entry; `sha256:genesis` for the first |
| `entryHash` | string | `sha256:` + hex SHA-256 of the entry without `entryHash`, canonicalised with RFC 8785 (JCS) |

## The receipt
| Field | Meaning |
| --- | --- |
| `receiptFormat` | `"0.1"` |
| `envelope.envelopeFormat` | `"0.1"` |
| `envelope.id` | unique id of the call |
| `envelope.protocol` / `operation` | `"mcp"` / `"tools/call"`; `"a2a"` / the A2A method; `"agent-tool"` / `"PreToolUse"` (a coding agent's own tool checked by repository rules, v0.21) |
| `envelope.tool` | the tool called |
| `envelope.caller.agent` | the agent's identity (did:key), when known; `onBehalfOf` for the user it acts for |
| `envelope.target.service` (and `version`) | the server called |
| `envelope.argumentsHash` | `sha256:` digest of the canonical arguments (arguments themselves are never stored) |
| `envelope.timestamp` | when the call arrived (ISO 8601) |
| `outcome` | `allow`, `deny` or `error` |
| `reason` | the human-readable reason for the decision |
| `issuedAt` | when the decision was made (ISO 8601) |
| `signatures` | one or more Ed25519 signatures over the receipt without `signatures`, canonicalised with RFC 8785, each naming its key (`kid`, a did:key) |

## Verification
1. Every receipt's signatures verify against their did:key.
2. `seq` starts at 1 and increases by one.
3. Each `prevHash` equals the previous `entryHash` (`sha256:genesis` first).
4. Each `entryHash` equals the SHA-256 of the canonical entry without `entryHash`.
5. Optional: signed checkpoints (`saktum receipts checkpoint`) let an outside party detect truncation.

RFC 8785 canonicalisation test vectors are in `test/v012.test.ts` and `test/sign.test.ts`. Check any log with:

```bash
npx saktum receipts conform receipts.jsonl
```
