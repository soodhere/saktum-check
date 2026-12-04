// Prints the identity (did:key) of a key file, creating the key if it doesn't exist. Usage: node whoami.mjs <key file>
import { generateKeyPairSync, createPrivateKey, createPublicKey } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const f = process.argv[2]; if (!f) { console.log("Usage: node whoami.mjs <key file>"); process.exit(1); }
if (!existsSync(f)) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" }))); console.log(`Created a new key in ${f}`); }
const pub = Buffer.from(createPublicKey(createPrivateKey({ key: JSON.parse(readFileSync(f, "utf8")), format: "jwk" })).export({ format: "jwk" }).x, "base64url");
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", bytes = Buffer.concat([Buffer.from([0xed, 0x01]), pub]);
let n = BigInt("0x" + bytes.toString("hex")), s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
console.log(`did:key:z${s}`);
