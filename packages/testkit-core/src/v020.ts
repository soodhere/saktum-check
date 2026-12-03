// v0.20: policy simulation over past receipts, least privilege learned from real usage, identity-provider (OIDC)
// token verification, and approval notifications.
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import type { ReceiptLogEntry } from "./receipts.js";
import type { Mandate } from "./agentid.js";
import { evaluateCedar, type parseCedar } from "./v018c.js";

const isRead = (e: ReceiptLogEntry) => /^(ok-read|observed-ok-read)$/.test(String(e.result.code ?? "")) || (e.result as { bom?: { decidedBy?: string } }).bom?.decidedBy === "ok-read";
const wasAllowed = (e: ReceiptLogEntry) => e.receipt.outcome === "allow";

/** Replay past calls against a proposed mandate (and optional Cedar policies). Receipts keep argument digests, not
 *  values, so argument-level rules (caps, allowed values) cannot be replayed; tool, autonomy and Cedar rules on the
 *  action class can. */
export function simulatePolicy(entries: ReceiptLogEntry[], m: Pick<Mandate, "allow" | "autonomy" | "agent">, cedar?: ReturnType<typeof parseCedar>) {
  const rows = entries.filter((e) => e.receipt.envelope.operation === "tools/call" || e.receipt.envelope.protocol === "mcp").map((e) => {
    const tool = e.receipt.envelope.tool; let would: "allow" | "approval" | "deny" = "allow"; let why = "allowed by the proposed mandate";
    if (m.allow.tools?.length && !m.allow.tools.includes(tool)) { would = "deny"; why = "not in the proposed mandate"; }
    else if (m.autonomy === "notify" && !isRead(e)) { would = "deny"; why = "notify-only mandate"; }
    else if (m.autonomy === "propose" && !isRead(e)) { would = "approval"; why = "propose mandate: changes need approval"; }
    if (would === "allow" && cedar) { const c = evaluateCedar(cedar, { principal: m.agent.id, action: tool, resource: "server", context: { actionClass: isRead(e) ? "read" : "action" } }); if (!c.allow) { would = "deny"; why = c.reason; } }
    const was = wasAllowed(e) ? "allow" : String(e.result.code ?? "").includes("approval") ? "approval" : "deny";
    return { seq: e.seq, tool, was, would, why };
  });
  const changed = rows.filter((r) => r.was !== r.would);
  return { total: rows.length, newlyBlocked: changed.filter((r) => r.was === "allow" && r.would === "deny"), newlyNeedApproval: changed.filter((r) => r.was !== "approval" && r.would === "approval"),
    newlyAllowed: changed.filter((r) => r.was !== "allow" && r.would === "allow"), unchanged: rows.length - changed.length,
    limits: "Argument-level rules (caps, allowed values, required fields) are not replayed: receipts store argument digests, not values." };
}

/** Least privilege learned from usage: the tools an agent actually used (and was allowed or approved to use). */
export function learnTools(entries: ReceiptLogEntry[]) {
  const used = new Map<string, { calls: number; reads: number }>();
  for (const e of entries) { const ok = wasAllowed(e) || String(e.result.code ?? "").startsWith("observed-"); if (!ok) continue;
    const t = e.receipt.envelope.tool; const u = used.get(t) ?? { calls: 0, reads: 0 }; u.calls++; if (isRead(e)) u.reads++; used.set(t, u); }
  const onlyReads = [...used.values()].every((u) => u.reads === u.calls);
  return { tools: [...used.keys()].sort(), usage: Object.fromEntries(used), onlyReads };
}

/** Verify an OIDC ID or access token (RS256 or ES256) against a JWKS, issuer and audience. Returns the user's claims. */
export function verifyOidcToken(token: string, jwks: { keys: Record<string, unknown>[] }, o: { issuer?: string; audience?: string; now?: number; skewSeconds?: number }) {
  const parts = token.split("."); if (parts.length !== 3) throw new Error("not a JWT");
  const dec = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;
  const header = dec(parts[0]!), claims = dec(parts[1]!);
  const alg = String(header.alg ?? ""); if (alg !== "RS256" && alg !== "ES256") throw new Error(`unsupported algorithm ${alg || "none"} (RS256 or ES256 required)`);
  const jwk = jwks.keys.find((k) => !header.kid || k.kid === header.kid); if (!jwk) throw new Error("no matching key in the JWKS");
  const key = createPublicKey({ key: jwk as never, format: "jwk" });
  const ok = cryptoVerify(alg === "RS256" ? "sha256" : "sha256", Buffer.from(`${parts[0]}.${parts[1]}`), alg === "ES256" ? { key, dsaEncoding: "ieee-p1363" } : key, Buffer.from(parts[2]!, "base64url"));
  if (!ok) throw new Error("the token's signature is not valid");
  const now = o.now ?? Math.floor(Date.now() / 1000), skew = o.skewSeconds ?? 60;
  if (typeof claims.exp === "number" && claims.exp + skew < now) throw new Error("the token has expired");
  if (typeof claims.nbf === "number" && claims.nbf - skew > now) throw new Error("the token is not yet valid");
  if (o.issuer && claims.iss !== o.issuer) throw new Error("the token's issuer does not match");
  if (o.audience) { const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]; if (!aud.includes(o.audience)) throw new Error("the token's audience does not match"); }
  const user = String(claims.email ?? claims.preferred_username ?? claims.upn ?? claims.sub ?? "");
  const groups = [...(Array.isArray(claims.groups) ? claims.groups : []), ...(Array.isArray(claims.roles) ? claims.roles : [])].map(String);
  return { user, subject: String(claims.sub ?? ""), issuer: String(claims.iss ?? ""), groups, expires: typeof claims.exp === "number" ? claims.exp : undefined };
}

/** A notification body for an approval request, in a shape Slack, Teams and generic webhooks accept ({ text }). */
export function approvalMessage(p: { agent: string; action: string; reason: string; id: string }) {
  return { text: `Saktum: ${p.agent} wants to run ${p.action}. ${p.reason}. Approve it in the Saktum console (request ${p.id}).`, saktum: { type: "approval-request", ...p } };
}
