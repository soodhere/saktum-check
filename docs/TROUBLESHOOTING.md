# Troubleshooting

## Verification outcomes
| Outcome | Meaning | What to do |
| --- | --- | --- |
| VERIFIED | Intact, and every signer is a key you trust | Nothing |
| INCOMPLETE | Intact and validly signed, but you supplied no trusted keys | Pass `--trust trusted-keys.json` (`{ "keys": ["did:key:..."] }`). An unpinned signature only proves "signed by this key" |
| UNVERIFIABLE | Signed by a key you do not trust, or not checkable | Confirm the signer out of band before adding it |
| TAMPERED | A signature or the hash chain does not match | Treat as an incident; do not rely on the content |

## Refusal codes (from the proxy)
| Code | Cause | Fix |
| --- | --- | --- |
| not-in-mandate | The tool is not in the agent's mandate | Add it to the mandate (re-sign), or use a permitted tool from the guidance |
| outside-credential-scope | The task credential does not cover this tool or record | Issue a credential for the task, or stay within `allowedValues` in the guidance |
| outside-user-permissions | The user the agent acts for lacks this permission | The user's own permissions apply; ask an authorised person |
| rule-violated | A mandate rule failed (for example a missing citation) | Follow the rule named in the guidance |
| approval-needed | The action needs a person's approval | Approve exactly this action (`saktum approvals approve`), then retry unchanged |
| toxic-flow | Sensitive data was read earlier in this session | Start a new session, or ask your user |
| circuit-open / revoked | The breaker or an owner stopped the agent | Investigate, then `saktum agent reinstate` with an approver and evidence |
| cluster-limit | A limit shared by several agents would be exceeded | Wait for the window, or raise the cluster limit |
| cedar-forbid / cedar-no-permit | A Cedar policy forbids it, or none permits it | Adjust the Cedar policies (Saktum supports a documented subset) |
| memory-drift | The agent's memory changed since approval, or the approval expired | Review the memory and take a new snapshot |
| quarantined | Too large a share of the agent's calls were refused | Investigate, then reinstate with an approver and evidence |
| unauthenticated-caller | An A2A request wasn't signed by an allowed agent, was stale, or was a replay | Sign each request with an allowed key (`--sign-outbound` on the caller's proxy) |
| user-not-authenticated | The identity-provider token was rejected (signature, expiry, issuer, audience or group) | Get a fresh token, check `--idp-issuer`/`--idp-audience`, or the group |
| prompt-drift | The system prompt differs from the one bound in the mandate | Re-create the mandate with the new prompt, if approved |
| secret-in-arguments | A secret was passed in the call | Refer to secrets by name; let the tool fetch them |
| tools-changed | The server's tools changed since they were pinned | Re-check the server and re-pin |
| error-fail-closed | The decision could not be made | Check the mandate, keys and revocation sources; Saktum refuses rather than guesses |

## Start-up problems
Run `saktum doctor -- <server command>`. "Exited during start-up" usually means missing credentials: pass them with
`--env NAME=VALUE` (your own environment is never passed). On busy machines doctor waits longer before diagnosing.
