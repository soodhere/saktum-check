// A reference adapter: emit Saktum receipts from your own gateway, proxy or sandbox, with no dependencies (Node 18+).
// Each decision becomes a signed (Ed25519, detached JWS over RFC 8785 canonical JSON), hash-chained entry in a JSON Lines
// log that `npx saktum receipts conform <file>` and `npx saktum receipts verify <file>` accept. See docs/SANDBOX-RECEIPTS.md.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

// RFC 8785 for the JSON this adapter writes (objects, arrays, strings, integers, booleans, null): sorted keys, no spaces.
export const canonicalize = (v) => v === null || typeof v !== "object" ? JSON.stringify(v)
  : Array.isArray(v) ? `[${v.map(canonicalize).join(",")}]`
  : `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(v[k])}`).join(",")}}`;
const sha256Tag = (s) => `sha256:${createHash("sha256").update(s, "utf8").digest("hex")}`;
const b64u = (b) => Buffer.from(b).toString("base64url");

// did:key for an Ed25519 public key: multibase base58btc of 0xed 0x01 + the 32-byte key.
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const base58 = (bytes) => { let n = BigInt(`0x${Buffer.from(bytes).toString("hex") || "0"}`), s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b === 0) s = "1" + s; else break; } return s; };
const didKey = (publicKey) => { const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32); return `did:key:z${base58(Buffer.concat([Buffer.from([0xed, 0x01]), raw]))}`; };

/** Load or create this gateway's signing key (keep it secret; one key per gateway). */
export function loadKey(file) {
  if (!existsSync(file)) { const { privateKey } = generateKeyPairSync("ed25519"); writeFileSync(file, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 }); }
  const privateKey = createPrivateKey(readFileSync(file)); return { privateKey, kid: didKey(createPublicKey(privateKey)) };
}
function signDoc(body, key) {
  const header = b64u(JSON.stringify({ alg: "EdDSA", kid: key.kid })), payload = b64u(canonicalize(body));
  return { ...body, signatures: [{ alg: "EdDSA", kid: key.kid, jws: `${header}..${b64u(sign(null, Buffer.from(`${header}.${payload}`), key.privateKey))}` }] };
}

/** A writer for one receipt log. record() appends one signed, chained receipt per decision. */
export function receiptWriter({ file, key, service, version }) {
  let last; if (existsSync(file)) { const lines = readFileSync(file, "utf8").trim().split("\n").filter(Boolean); if (lines.length) last = JSON.parse(lines[lines.length - 1]); }
  return {
    record({ tool, args = {}, outcome, reason, agent, protocol = "mcp", operation = "tools/call", status, latencyMs }) {
      if (!["allow", "deny", "error"].includes(outcome)) throw new Error("outcome must be allow, deny or error");
      const now = new Date().toISOString();
      const body = { receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol, operation, tool, caller: { agent: agent ?? key.kid }, target: { service, ...(version ? { version } : {}) },
        argumentsHash: sha256Tag(canonicalize(args)), timestamp: now }, outcome, ...(reason ? { reason } : {}), issuedAt: now };
      const receipt = signDoc(body, key);
      const base = { seq: (last?.seq ?? 0) + 1, receipt, result: { status: status ?? (outcome === "deny" ? "blocked" : "ok"), ...(latencyMs !== undefined ? { latencyMs } : {}) }, prevHash: last?.entryHash ?? "sha256:genesis" };
      const entry = { ...base, entryHash: sha256Tag(canonicalize(base)) };
      appendFileSync(file, JSON.stringify(entry) + "\n"); last = entry; return entry;
    }
  };
}

// Example: node adapter.mjs demo.jsonl  ->  then: npx saktum receipts conform demo.jsonl
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const out = process.argv[2] ?? "adapter-demo.jsonl";
  const w = receiptWriter({ file: out, key: loadKey(process.env.ADAPTER_KEY ?? "adapter-key.pem"), service: "billing-api", version: "2.4.0" });
  w.record({ tool: "list_invoices", args: { customer: "c_123" }, outcome: "allow", reason: "read-only, within policy" });
  w.record({ tool: "refund_invoice", args: { invoice: "in_9", amount: 120 }, outcome: "deny", reason: "refunds over 100 need a person" });
  w.record({ tool: "send_receipt", args: { invoice: "in_8" }, outcome: "allow", reason: "allowed by the platform policy" });
  console.log(`Wrote 3 receipts to ${out}. Check: npx saktum receipts conform ${out}`);
}
