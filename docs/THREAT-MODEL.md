# Threat model v2 (Saktum Check v0.12)

**System:** the `saktum` command on a customer's machines or CI; the proxy between agents and MCP servers (local, or
remote through `saktum bridge`); local files for keys, mandates, approvals, revocations, receipts and wallets; the public
ledger and census. **Untrusted inputs:** agents (they may be manipulated), MCP servers (tool definitions and outputs),
the network, and any file an agent's OS user can write.

| # | Threat | Mitigation in v0.12 | Residual risk |
| --- | --- | --- | --- |
| S1 | A compromised agent deletes its own revocation | Revocations signed by the owner or operator; once a revocation is seen it is recorded in the append-only receipt chain and enforced from then on; optional remote revocation list (`--revocations-url`) the agent cannot edit | Run the proxy under a separate OS user so the agent cannot touch its files |
| S2 | Wallet balances edited | Wallet entries chained and signed; `chargeCall` refuses to spend from a wallet that fails verification; `wallet verify` | The provider keeps its own authoritative record |
| S3 | Newest receipts deleted (truncation) | Signed checkpoints (`--checkpoint-every`, `receipts checkpoint`); `ledger check --receipts` detects deletion and rewriting | Keep checkpoints off the agent's machine |
| S4 | Guessable argument values recovered from digests | Keyed digests (`--digest-key env:VAR`) | Protect the digest key like any secret |
| S5 | Bridge credentials visible in the process list | `--header-env Name=VAR` | Environment variables are visible to the same OS user |
| S6 | Organisation claims a domain it does not control | `org verify-domain`: DNS TXT `_saktum.<domain>` or `/.well-known/saktum.json`, re-checkable by anyone | DNS or web compromise of the domain itself |
| S7 | A single ledger operator rewrites history | Signed ledger checkpoints, independent witnesses (`ledger witness`), mirrors; anyone can verify the full chain | Needs witnesses to participate |
| S8 | A leaked approval link approves later requests | Per-request, single-use links (`--approval-secret`); approvals expire and are used once | A leaked link can approve only its own pending request until it expires |
| S9 | Implementations disagree on what was signed | Canonical JSON proven compatible with RFC 8785 by its test vectors | — |
| S10 | Errors open the gate | Fail-closed: any error during a decision refuses the call (`error-fail-closed`) | — |
| S11 | A server silently changes its tools (rug pull) | Tool pinning (`--pin sha256:...`): calls refused if the fingerprint differs (`tools-changed`); `watch` alerts | Pins must be updated after an intended change |
| S12 | An approval replayed by editing the used-list | Single use also enforced through the signed receipt chain | — |
| S13 | The agent reads its key and forges receipts | Keys from the OS keychain, environment or an external signer (`exec:`, for cloud key services and hardware modules); proxy under its own OS user | An attacker with the proxy's OS account |
| S14 | Supply-chain compromise of CI or the ledger bot | Actions pinned to commits; bots pinned to an exact version; CodeQL, Dependabot, Scorecard; npm provenance; Sigstore-signed bundles | Upstream compromise of a pinned commit before review |
| S15 | Website injection or framing | Content-security and permissions policies, no framing, nosniff | Static site with inline scripts |

**Out of scope:** detecting prompt injection inside models; agents inside SaaS platforms (gateway phase); an external
penetration test and SOC 2 (planned after funding, before enterprise general availability).

## The load-bearing assumption (v0.18)
Saktum governs the calls that go through it, on a machine you control. Whoever controls that machine, its keys or
its configuration can bypass Saktum, and an agent with another route to its tools is not governed. Mitigations: run
the agent confined so the proxy is its only exit (`starters/confined`), keep signing keys in a keychain or external
signer, require signed policies and deployment gates, and have witnesses and counterparties countersign receipts.

## The self-attestation gap, and Saktum's answer
A control point's own log is written by the thing it describes. Saktum's receipts are tamper-evident, but if the
operator controls the proxy, the receipts alone cannot prove the proxy was configured honestly. Saktum narrows this
in three ways: independent witnesses countersign checkpoints; counterparties countersign receipt logs
(`saktum receipts countersign`, `receipts verify --require-countersign`), so the other company attests to the same
history; and, on the roadmap, a hosted gateway that runs in a TEE and attests itself. Software-only evidence is
labelled as such, including in TRACE records (`software-only`, Level 0).

## v0.20 additions
**Gateway.** Agents authenticate with bearer tokens; only SHA-256 hashes are stored and compared in constant time.
Tokens are as sensitive as passwords: serve the gateway on localhost or behind TLS, and rotate a token by re-running
`gateway add-agent`. Each agent and server pair runs in its own proxy process with that agent's mandate, so one agent
cannot use another's permissions. Request bodies are capped; streaming responses are not offered. Whoever controls the
gateway host can bypass it (the load-bearing assumption applies unchanged).

**Identity-provider tokens.** Only RS256 and ES256 are accepted (no "none", no symmetric algorithms); signature,
expiry, not-before, issuer and audience are checked. A rejected token makes every call fail closed. The token is
verified once at start-up, so restart the proxy when the token is renewed. JWKS fetched over HTTPS is trusted as
served: pin it from a file for higher assurance.

**Notifications.** Webhook messages contain the agent name and the masked action summary (secrets hidden), never full
arguments. Treat the webhook URL as a secret.

**Simulation and learning.** Simulation cannot replay argument-level rules because receipts store argument digests, by
design; results say so. Learned mandates must still be signed by the owner and are previewed with simulation.

**Fuzzing.** Cedar, SQL and Kubernetes facet, receipt-log, action-summary and token parsers are exercised with
thousands of random inputs per test run; they must return or throw an Error, never crash or hang.
