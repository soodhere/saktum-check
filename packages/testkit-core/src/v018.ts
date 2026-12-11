// v0.18: honest verification outcomes with pinned trust, TRACE Trust Records, counterparty countersignatures,
// look-alike package detection.
import { sign as edSign } from "node:crypto";
import { canonicalize, sha256Tag, signDocument, verifyDocument, type SigningKey } from "@saktum/sign";
import type { ReceiptLogEntry } from "./receipts.js";
import { verifyReceiptLog } from "./receipts.js";
import { POPULAR_MCP_PACKAGES } from "./popular-mcp.js";

/** Four honest outcomes. A signature only proves "signed by this key"; trust needs keys supplied from outside the document. */
export type Outcome = "VERIFIED" | "TAMPERED" | "INCOMPLETE" | "UNVERIFIABLE";
export interface Trust { keys: string[] }
export const OUTCOME_EXIT: Record<Outcome, number> = { VERIFIED: 0, INCOMPLETE: 10, UNVERIFIABLE: 20, TAMPERED: 30 };
export const OUTCOME_MEANING: Record<Outcome, string> = {
  VERIFIED: "intact, and every signer is one of the keys you trust",
  INCOMPLETE: "intact and validly signed, but no trusted keys were supplied, so who signed it is not established",
  UNVERIFIABLE: "intact, but signed by a key you have not said you trust (or the document could not be checked)",
  TAMPERED: "a signature or the hash chain does not match: the content changed after signing",
};
export function outcomeOf(intact: boolean | undefined, signers: string[], trust?: Trust): Outcome {
  if (intact === undefined) return "UNVERIFIABLE";
  if (!intact) return "TAMPERED";
  if (!trust || trust.keys.length === 0) return "INCOMPLETE";
  return signers.length > 0 && signers.every((s) => trust.keys.includes(s)) ? "VERIFIED" : "UNVERIFIABLE";
}
export function verifyReceiptsWithTrust(entries: ReceiptLogEntry[], trust?: Trust) {
  const v = verifyReceiptLog(entries);
  // verifyReceiptLog already checks every signature (v0.24: no second pass).
  const sigOk = !v.errors.some((e) => e.endsWith("signature not valid"));
  const signers = [...new Set(entries.flatMap((e) => e.receipt.signatures.map((s) => (s as { kid?: string }).kid ?? "")))].filter(Boolean);
  return { outcome: outcomeOf(v.ok && sigOk, signers, trust), signers, errors: v.errors };
}
export function verifyDocWithTrust(doc: unknown, trust?: Trust) {
  try { const r = verifyDocument(doc as never); return { outcome: outcomeOf(r.valid, r.kid ? [r.kid] : [], trust), signers: r.kid ? [r.kid] : [] }; }
  catch { return { outcome: "UNVERIFIABLE" as Outcome, signers: [] as string[] }; }
}

/** Counterparty or witness countersignature over a receipt log's tip: the other side attests it saw exactly this history. */
export function countersignLog(entries: ReceiptLogEntry[], key: SigningKey) {
  const tip = entries[entries.length - 1];
  if (!tip) throw new Error("Nothing to countersign: the receipt log is empty.");
  return signDocument({ countersignFormat: "0.1", seq: tip.seq, entryHash: tip.entryHash, at: new Date().toISOString() }, key);
}
export function verifyCountersigns(entries: ReceiptLogEntry[], sigs: unknown[], required: string[]) {
  const ok = new Set<string>();
  for (const s of sigs) { const d = s as { seq?: number; entryHash?: string }; const v = verifyDocument(s as never);
    const at = entries.find((e) => e.seq === d.seq); if (v.valid && v.kid && at && at.entryHash === d.entryHash) ok.add(v.kid); }
  const missing = required.filter((k) => !ok.has(k));
  return { ok: missing.length === 0, signers: [...ok], missing };
}

/** TRACE v0.2 Level 0 (software-only) Trust Record for one session's receipts, signed in TRACE's format:
 *  Ed25519 over RFC 8785 canonical JSON, public key in cnf.jwk. Model identity must be declared; never invented. */
export const TRACE_PROFILE = "tag:agentrust-io.com,2026:trace-v0.2";
export function traceRecord(entries: ReceiptLogEntry[], o: { model?: { provider: string; model_id: string }; dataClass?: string; policyDigest: string; artifactDigest: string; engine: string }, key: SigningKey) {
  if (!o.model?.provider || !o.model?.model_id) throw new Error("TRACE requires the model's identity; declare it with --model provider/model_id (Saktum does not observe the model and will not invent it).");
  if (entries.length === 0) throw new Error("No receipts: nothing to record.");
  const last = entries[entries.length - 1]!, agent = entries.find((e) => e.receipt.envelope.caller.agent)?.receipt.envelope.caller.agent;
  if (!agent) throw new Error("The receipts carry no agent identity (run the proxy with --agent-key).");
  const record: Record<string, unknown> = {
    eat_profile: TRACE_PROFILE,
    iat: Math.floor(Date.parse(last.receipt.issuedAt) / 1000),
    subject: agent,
    model: { provider: o.model.provider, model_id: o.model.model_id },
    // Software commitment (documented preimage): sha256 of canonical {engine, policy} so a verifier can recompute it.
    runtime: { platform: "software-only", measurement: sha256Tag(canonicalize({ engine: o.engine, policy: o.policyDigest })) },
    policy: { bundle_hash: o.policyDigest, enforcement_mode: "enforce" },
    data_class: o.dataClass ?? "internal",
    build_provenance: { slsa_level: 1, digest: o.artifactDigest },
    appraisal: { status: "none", verifier: "https://saktum.vercel.app" },
    tool_transcript: { hash: sha256Tag(canonicalize(entries.map((e) => e.entryHash))), call_count: entries.length },
  };
  const jwk = key.publicKey.export({ format: "jwk" }) as { x: string };
  const payload = { ...record, cnf: { jwk: { kty: "OKP", crv: "Ed25519", x: jwk.x } } };
  const body = Buffer.from(canonicalize(payload));
  const sig = key.signer ? key.signer(body) : edSign(null, body, key.privateKey);
  return { ...payload, signature: sig.toString("base64url") };
}

/** Look-alike package names: within two edits of a popular MCP package, or the same name under a different scope. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}
export function lookalikeOf(name: string, popular: readonly string[] = POPULAR_MCP_PACKAGES): string | undefined {
  const n = name.toLowerCase().replace(/@[^/]*$/, "") === name.toLowerCase() ? name.toLowerCase() : name.toLowerCase();
  if (popular.includes(n)) return undefined;
  const base = (s: string) => s.replace(/^@[^/]+\//, "");
  for (const p of popular) {
    if (base(p).length >= 6 && base(p) === base(n) && p !== n) return p;
    if (p.length >= 6 && distance(n, p) <= (p.length >= 12 ? 2 : 1)) return p;
  }
  return undefined;
}

/** Trust score (0 to 1000) from an agent's own track record: clean actions raise it, refusals and stops lower it,
 *  and it drifts back towards the starting score when the agent is idle. A summary for people, not a decision input. */
export function trustScore(entries: ReceiptLogEntry[], now = new Date()) {
  if (entries.length === 0) return { score: 500, band: "Standard", basis: "no track record yet" };
  if (!verifyReceiptLog(entries).ok) return { score: 0, band: "Untrusted", basis: "the receipt log does not verify" };
  let s = 500, clean = 0, refused = 0, stops = 0, corrected = 0;
  for (const e of entries) {
    const c = e.result.code ?? "ok";
    if (e.receipt.outcome === "allow" && !e.result.flags?.some((f) => f.startsWith("hidden") || f.startsWith("secret"))) { clean++; s += 2; }
    if (e.result.flags?.includes("self-corrected")) { corrected++; s += 5; }
    if (e.receipt.outcome === "deny" && c !== "approval-needed") { refused++; s -= c === "revoked" || c === "circuit-open" ? 0 : 15; }
    if (c === "revoked" || c === "circuit-open") stops++;
  }
  s = Math.min(s, 500 + 300 + corrected * 5) - stops * 200;
  const idleDays = (now.getTime() - Date.parse(entries[entries.length - 1]!.receipt.issuedAt)) / 86_400_000;
  s = 500 + (s - 500) * Math.pow(0.9, Math.max(0, idleDays) / 30);
  const score = Math.max(0, Math.min(1000, Math.round(s)));
  const band = score >= 800 ? "Proven" : score >= 650 ? "Trusted" : score >= 500 ? "Standard" : score >= 300 ? "Probation" : "Untrusted";
  return { score, band, basis: `${clean} clean, ${refused} refused, ${corrected} self-corrected, ${stops} stop(s), ${Math.round(idleDays)} day(s) idle` };
}
