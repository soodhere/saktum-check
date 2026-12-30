# Receipts from your own sandbox, proxy or gateway

Built your own agent platform? Keep it. Isolation and central policy decide what an agent may do. Saktum adds a record
of what each agent did that people outside your walls can verify, and checks on the third-party tools your agents call.

Your gateway can write Saktum receipts directly. `examples/receipts-adapter/adapter.mjs` is a reference adapter with no
dependencies (Node 18 or later): copy it into your gateway.

```js
import { loadKey, receiptWriter } from "./adapter.mjs";
const w = receiptWriter({ file: "receipts.jsonl", key: loadKey("gateway-key.pem"), service: "billing-api", version: "2.4.0" });
w.record({ tool: "refund_invoice", args: { invoice: "in_9", amount: 120 }, outcome: "deny", reason: "refunds over 100 need a person" });
```

Each decision becomes a signed, hash-chained entry: Ed25519 over RFC 8785 canonical JSON, with the arguments kept only as
a hash. Then:

```bash
npx saktum receipts conform receipts.jsonl     # does the log follow the format? (every check must pass)
npx saktum receipts verify receipts.jsonl      # signatures and the hash chain
npx saktum report --receipts receipts.jsonl    # the weekly summary, from your own gateway's receipts
```

Writing it in another language: the format is in `docs/RECEIPTS-SPEC.md` and the schemas in `contracts/`
(`receipt.schema.json`, `envelope.schema.json`). `receipts conform` tells you exactly which rule an implementation breaks.

Keep the key on the gateway, one key per gateway, and publish its did:key so others know whose receipts they are.
