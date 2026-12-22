# From trust to a marketplace (v0.8)

Agents find tools, agree terms with their providers, and meter each call in prepaid credits, with every party
accountable and every call on record. Everything runs locally and is open source. Saktum never holds or moves money:
credits are prepaid and closed-loop, and the provider invoices from signed usage statements (v0.27).

```
npx saktum demo --story marketplace        # the whole flow in one run
```

## 1. Identity chains: every agent traceable to a person and an organisation
```
npx saktum org init --name "Acme Corp" --domain acme.example --key org-key.json
npx saktum identity issue --from org-credential.json --key org-key.json --type member --name "Priya" --role "procurement lead" --subject-key priya-key.json --out priya.json
npx saktum identity issue --from priya.json --key priya-key.json --type agent --name "Acme shopping agent" --subject-key agent-key.json --out agent.json
npx saktum identity verify agent.json      # Acme Corp -> Priya (procurement lead) -> Acme shopping agent
npx saktum identity orphans agent.json --revoked revoked.json   # agents whose sponsor left, expired or was revoked
```
Each credential is signed by its issuer; the chain is verified link by link. Agents cannot issue credentials.

## 2. Manifests and the catalogue: find tools by intent
```
npx saktum manifest create --publisher "Demo Grocer" --key grocer-key.json --per-call 1 --rate pay_for_order=5 -- npx -y the-store-server
npx saktum catalog add saktum-manifest.json
npx saktum catalog search "buy weekly groceries for the office" --max-risk R4
```
A manifest is signed by its publisher: capabilities with action classes and domain fields (from semantic bindings),
intents such as `pay:commerce`, categories, rates in credits, and the server's grades and risk tier.

## 3. Agreements: smart contracts as signed documents
```
npx saktum agreement draft --manifest saktum-manifest.json --invoker <acme-did> --invoker-name "Acme Corp" --purpose "Weekly office groceries" --term "Deliveries to the Acme office only" --key grocer-key.json
npx saktum agreement accept saktum-agreement.json --key org-key.json
npx saktum agreement verify saktum-agreement.json
```
Default terms (template `saktum-default-0.1`) plus specific terms, scope, rates, limits, data terms and a dispute
contact. The provider signs, the invoker countersigns; any change breaks the signatures.

## 4. Metering in prepaid credits
```
npx saktum wallet topup --account <acme-did> --credits 500
npx saktum proxy --mandate agent-mandate.json --credential agent.json --agreement saktum-agreement.json --wallet saktum-wallet.json --enforce -- npx -y the-store-server
npx saktum usage --agreement saktum-agreement.json --key grocer-key.json
npx saktum kpi
```
The proxy checks the agent's accountability chain leads to the agreement's invoker (`identity-chain`), refuses calls
outside the agreement (`outside-agreement`) or without a valid one (`no-valid-agreement`), and meters each call
(double-entry: the invoker is debited into the agreement's metered account; the provider is never credited); with too
little credit the call is refused (`insufficient-credit`). Receipts record the credits and balance; usage statements
list calls and credits per tool, with the receipt hashes, and the provider invoices from them, outside Saktum.
The buyer checks a statement against its own receipts with `saktum usage check` (v0.27).

## 5. Sponsored testing (v0.27; replaces bounties)
A publisher sponsors testing of its own tool and pays rewards itself, outside Saktum; findings are committed, then
revealed, published after 90 days, and disputes go to panels. It never changes the grade. See [NETWORK.md](NETWORK.md).
The older `contracts/bounty.schema.json` and `saktum bounty validate` remain for compatibility. Public programmes wait
for a legal review of the tester terms.
