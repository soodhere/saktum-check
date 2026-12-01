# Test coverage of decision codes

Every decision code Saktum can emit should be exercised by at least two tests, so that removing or weakening a check
makes a test fail (a rule is "load-bearing" when a test notices it is gone; two give margin). `test/load-bearing.test.ts`
enforces this. These codes currently have fewer than two and are listed openly; the list may only shrink:

- `cluster-limit`
- `error-fail-closed`
- `identity-chain`
- `insufficient-credit`
- `money-not-granted`
- `no-valid-agreement`
- `outside-agreement`
- `tools-changed`

Verification paths were audited for fail-open shortcuts in v0.18 (exceptions mark a check as failed); none were found.
Cite test counts from the test runner's output, not from prose.
