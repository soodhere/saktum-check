# The trust network (v0.27)

Trust that rises as others verify it, without money changing hands through Saktum. Everything here is a signed file;
the public ledger records what people choose to submit, and anyone can recompute every conclusion from it.

```
npx saktum demo --story network        # all of it, end to end, with real checks, signatures and a real ledger
```

## Three axes, one per question a buyer asks

| Axis | Question | Comes from | Can it be bought? |
| --- | --- | --- | --- |
| **Grade** | How good is it? | Deterministic checks, the same formula for everyone | Never |
| **Assurance** | Who checked it besides the publisher? | The ledger: reproductions, disagreements, accredited reviews | No: paid testing is labelled, and only an independent rerun counts |
| **Track record** | How has it behaved? | Signed, chained receipts | No |

Assurance levels (in the result contract since v0.1; computed from v0.27):

- **L1 self-tested**: the publisher's own signed result.
- **L2 independently reproduced**: at least one party other than the publisher (another key, not declaring the
  publisher's organisation) reproduced every scored check the original decided, in the last 30 days, and no
  independent disagreement is open.
- **L3 accredited review**: L2, plus a passed review by a reviewer *you* accept (`--accredited <did>`). Saktum
  certifies nothing itself; the ledger records who reviewed what.
- **L4 continuously verified**: L3, plus at least three independent reproductions spread over 40+ days in the last 90.

## Reproduce

```
npx saktum reproduce their-report.json -- npx -y @their/mcp-server@1.2.3
npx saktum ledger append saktum-reproduction.json --ledger my-ledger.jsonl    # or submit it to the public ledger
npx saktum assurance their-report.json --ledger my-ledger.jsonl
```

The comparison needs the same tools (tools fingerprint) and the same check packs (use the same Saktum version as the
original). Only checks the original decided (pass or fail) are compared; checks it skipped are not counted. Verdicts:
`reproduced` (no differences, at least 5 checks and 80% of them compared), `partly`, `not-reproduced` (with the
differences) or `not-comparable` (with the reason). A publisher cannot reproduce its own result.

## Invitations and sponsored programmes

Passive checks run against anything. Active checks call tools, so they run only under the owner's signed invitation:

```
npx saktum invite create --server refundpro --target https://sandbox.example/mcp --sandbox https://sandbox.example/mcp \
  --active --call issue_refund --until 2027-03-31 --owner-name "Acme Payments"
npx saktum reproduce report.json --invitation saktum-invitation.json --active
```

The invitation carries a safe-harbour **template**: review it with your lawyer before you share it.

A publisher may sponsor testing of its own tool to show buyers it is good:

```
npx saktum programme create --invitation saktum-invitation.json --reward 'critical=$1,500' --reward 'high=$600'
```

Rules enforced by the format: rewards are paid by the sponsor, outside Saktum (`paidBy: "sponsor, outside Saktum"`);
`affectsGrade` is always `false`; findings are published after 90 days, fixed or not; testers are paid per valid
finding, never for a clean report. A reproduction made in a programme counts for assurance and is labelled.

## Findings: commit, respond, reveal

```
npx saktum finding new --title "..." --severity critical --description "..." --step "..."   # private file with a salt
npx saktum finding commit saktum-finding.json --server refundpro        # only the signed digest goes public
npx saktum finding respond --commit saktum-finding-commit.json --decision disputed --reason "..."   # the owner
npx saktum finding reveal saktum-finding.json --commit saktum-finding-commit.json
npx saktum finding status fnd_... --ledger my-ledger.jsonl
npx saktum finding due                                               # past the 90-day disclosure date, not yet published
```

- **Priority:** the first valid commit in the ledger wins among duplicates.
- **Only the owner's response counts:** the publisher (who signed the tool's results), the invitation's owner or the
  programme's sponsor.
- **Disclosure:** 90 days from the commit, fixed or not. The tester shares the finding (with its salt) with the owner
  privately; either may publish the reveal, which must match the commitment.
- **Regression:** a finding may carry a `regressionTest`; `saktum finding regression` adds it to `saktum.tests.yaml`.

## Dispute panels

```
npx saktum panel draw --commit saktum-finding-commit.json --owner <publisher did>     # anyone can redo the draw
npx saktum panel open --commit saktum-finding-commit.json --reviewer <did> ... --seed <seed>
npx saktum panel vote --panel saktum-panel.json --vote valid --reason "..."           # submit the vote; keep the reveal
npx saktum panel tally pnl_... --ledger my-ledger.jsonl
npx saktum panel decide pnl_...
```

Reviewers are drawn deterministically (seeded by the finding's commitment) from testers with at least 10 reputation
points who are neither the owner nor the tester. Each reviewer submits a digest of their vote, then the vote itself;
a reveal counts only if it matches a vote committed before the deadline. The majority of the panel decides; anyone
recounts it from the ledger. Reviewer fees, if any, are fixed whatever the vote and paid outside Saktum.

## Reputation

`saktum tester profile` computes a tester's reputation from the ledger alone: 10 points per confirmed reproduction,
2 per other reproduction, severity points per confirmed finding (critical 40, high 25, medium 10, low 5), minus 15 per
rejected finding, 5 per panel served and 3 more when on the majority. Levels: New, Contributor (30), Trusted (150),
Senior (500). It is not a token and has no cash value.

## Trust between companies

```
npx saktum receipts cosign their-receipts.jsonl --service refundpro     # sign the receipts of calls made to you
npx saktum receipts compare mine.jsonl theirs.jsonl                     # the same calls, call by call
npx saktum usage --agreement agreement.json mine.jsonl --key provider.json --out statement.json
npx saktum usage check statement.json --receipts mine.jsonl --agreement agreement.json
npx saktum dispute pack --claim "..." --raised-by "Northwind" --mine mine.jsonl --theirs theirs.jsonl --agreement agreement.json --statement statement.json
npx saktum trust-centre --org "Acme Payments" --result report.json --agreement agreement.json
npx saktum verify-pack saktum-trust-centre
```

Agreements (template `saktum-default-0.2`) say who invoices: the provider, from signed usage statements; platform take:
none. Prepaid credits are closed-loop: a metered call debits the buyer into the agreement's metered account and never
credits the provider; credits are never cashed out or sent to another organisation. Saktum never holds or moves money.

## Formats

`contracts/reproduction`, `invitation`, `programme`, `finding`, `finding-statement`, `panel-statement`, `review`,
`dispute` and `trust-centre` schemas (JSON Schema 2020-12). All statements are `statementFormat: "0.1"`, signed with
Ed25519 over RFC 8785 canonical JSON, and accepted by `saktum ledger append`.
