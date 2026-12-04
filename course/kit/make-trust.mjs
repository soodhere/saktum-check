// Writes trust.json with the signing key of a receipt log, so verification can say VERIFIED.
// Usage: node make-trust.mjs [receipt log]   (default: agent/receipts.jsonl)
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2] ?? "agent/receipts.jsonl";
const first = JSON.parse(readFileSync(file, "utf8").split("\n").find((l) => l.trim()));
const kid = first.receipt.signatures[0].kid;
writeFileSync("trust.json", JSON.stringify({ keys: [kid] }, null, 2) + "\n");
console.log(`trust.json: we trust ${kid.slice(0, 32)}...`);
