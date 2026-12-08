# Security questionnaire (pre-answered)

Answers to the questions security reviews ask most, for Saktum (open source, self-hosted), current to v0.21. Copy them
into your vendor-risk tool. Every answer can be checked in the code; where something is not done, it says so.

## Product and data

| Question | Answer |
| --- | --- |
| Is Saktum a hosted service? | No. Saktum runs entirely in your environment: laptops, servers, CI, or your own gateway host. Nothing operated by Saktum is in the data path. |
| What customer data does Saktum process or store? | None reaches Saktum. Evidence (receipts, reports, mandates) is written to files you choose. |
| What data do the local components see? | The proxy and gateway see the agent's tool calls and results in memory. Receipts store argument and output **digests**, not values. The coding-agent hook sees the tool name and input (for example a shell command) and stores only a digest. The exposure assessment reads agent configuration files and counts credentials without reading them out; from v0.22 it also reads installed agent skills (SKILL.md) to look for hidden instructions, and never outputs their contents. Git hooks (v0.22) read the staged changes to look for credentials and report only the file and kind, never the value. From v0.23 the Claude Code hook also reads the model name and token counts from the session transcript Claude Code keeps on the developer's machine; message content is never read into receipts or output. `saktum ui` serves a page on 127.0.0.1 only, behind an access token, from the same local files. |
| Data residency | Yours: files stay on your systems. |
| Telemetry | None. Saktum makes no network calls of its own except those you configure (approval webhooks, notification webhooks, remote revocation lists, and from v0.22 the optional OSV vulnerability lookup for package installs, which sends package names and exact versions only, off by default) and the npm download when run with npx. Contributions to the public exposure and verified-call counts are pre-filled GitHub issues the person chooses to submit; nothing is sent automatically. |
| Subprocessors | None. |
| Use of AI | No language model decides anything. Every decision is a deterministic rule and is reproducible from the receipt. |

## Identity, access and keys

| Question | Answer |
| --- | --- |
| Authentication | Local use relies on operating-system permissions. The approvals console listens on localhost and requires a one-time token. The gateway issues a bearer token per agent (stored as a SHA-256 hash). Identity-provider tokens (RS256/ES256 from Okta, Entra ID or similar) can bind a person to an agent's calls; the token is checked once at start. Not yet tested against every provider. |
| Role-based access | Agents get owner-signed mandates (tools, servers, argument limits, autonomy, expiry). Two-person approval (quorum) for chosen actions. Coding agents get repository rules that block or ask before dangerous actions. Single sign-on for the console is not built. |
| Key management | Ed25519 keys, created locally. Can be held in the macOS Keychain, Linux secret service or Windows DPAPI, passed by environment variable, or delegated to an external signer (`--key exec:`). Rotation and revocation are recorded as signed ledger statements. |
| Passkeys | Supported for approvals (WebAuthn, ES256 and EdDSA). Beta. |

## Logging, monitoring and evidence

| Question | Answer |
| --- | --- |
| Audit logging | Every governed call produces a signed receipt (decision, reason, rule, digests) in a hash chain. Any edit, deletion or reordering is detected. Checkpoints, countersignatures by a counterparty and anchoring in a public ledger are available. |
| Export | OpenTelemetry (OTLP/JSON, GenAI conventions), CSV, TRACE v0.2 records, evidence packages, and control-mapped CSV for GRC tools (`saktum evidence --grc`). |
| Verification by others | `saktum receipts verify` reports one of four states: verified, incomplete (no trusted keys given), unverifiable, tampered. Third parties can verify without Saktum's involvement. |
| Monitoring | Daily re-checks of approved servers (`saktum watch`), breaker and quarantine signals in the proxy, webhook notifications for approvals. |

## Secure development and supply chain

| Question | Answer |
| --- | --- |
| Source availability | Open source, Apache-2.0: github.com/soodhere/saktum-check. |
| Testing | Automated tests on Linux, macOS and Windows on every change; parser fuzzing (2,000 generated inputs per run); the Saktum Academy course (every command) runs before each release. |
| Static analysis and dependencies | CodeQL, OpenSSF Scorecard, Dependabot, dependency audit in CI. GitHub Actions pinned by commit. |
| Release integrity | npm provenance; CycloneDX SBOM on every release; the single-file bundle is signed with Sigstore (cosign) and published with its SHA-256. |
| Threat model | docs/THREAT-MODEL.md (including what Saktum assumes and does not protect), docs/SECURITY-ARCHITECTURE.md, docs/HARDENING.md. |
| Vulnerability management | Private reporting via GitHub security advisories; acknowledgement within 3 business days; 90-day coordinated disclosure (SECURITY.md). |
| Penetration test, SOC 2, ISO 27001 | None yet. A penetration test is planned after funding. The code is open for your own review, and design partners may test it. |

## Limits you should know

| Topic | Limit |
| --- | --- |
| Shell rules for coding agents | Pattern checks on commands, not a sandbox. A determined agent could hide a command. Use them with the agent's own permission settings, not instead of them. If the hook cannot run, Claude Code allows the action: `saktum rules status` proves it runs and blocks. |
| Gateway | JSON-RPC over HTTP; streaming responses are not supported yet. One proxy process per agent and server. |
| Exposure assessment | Reads configuration only. Capabilities are guessed from names; the deep check (`saktum scan-config --yes`) reads real tool definitions. |
| Self-signed evidence | Local signatures prove the record was not changed, not who ran the agent. Pin trusted keys (`--trust`) or add countersignatures for independence. |

## Continuity

| Question | Answer |
| --- | --- |
| What if Saktum stops? | Everything keeps working: it is open source and runs in your environment. Receipt and mandate formats are published (docs/RECEIPTS-SPEC.md, contracts/). |
| Support | GitHub issues and discussions today. Design partners get direct support. |
