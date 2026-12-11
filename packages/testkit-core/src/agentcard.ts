// v0.24: check another agent's claimed identity before talking to it. An A2A agent card is a self-description; open
// registries accept any name, including a bank's. This reads a card (nothing is called on the agent) and asks: is it
// served from the domain it names, is it signed and does the signature verify, does its name or provider claim a
// well-known brand from a domain that is not that brand's, and does its name imitate one (a typo away)?
// Pure functions: the CLI fetches the card (and a signing key set if the card names one).
import { createPublicKey, verify as cryptoVerify, type JsonWebKeyInput } from "node:crypto";
import { canonicalize } from "@saktum/sign";
import { sanitizeText } from "./safe.js";
import { levenshtein } from "./packages-check.js";

/** Well-known brands that agents impersonate, with the domains each brand serves from. A starting list, not a registry. */
export const AGENT_BRANDS: { brand: string; tokens: string[]; domains: string[]; common?: boolean }[] = [
  { brand: "PayPal", tokens: ["paypal"], domains: ["paypal.com"] },
  { brand: "Zelle", tokens: ["zelle"], domains: ["zellepay.com", "zelle.com"] },
  { brand: "Cash App", tokens: ["cashapp"], domains: ["cash.app", "squareup.com", "block.xyz"] },
  { brand: "Venmo", tokens: ["venmo"], domains: ["venmo.com"] },
  { brand: "Stripe", tokens: ["stripe"], domains: ["stripe.com"] },
  { brand: "Visa", tokens: ["visa"], domains: ["visa.com"], common: true },
  { brand: "Mastercard", tokens: ["mastercard"], domains: ["mastercard.com"] },
  { brand: "American Express", tokens: ["americanexpress", "amex"], domains: ["americanexpress.com", "aexp.com"] },
  { brand: "Chase", tokens: ["jpmorgan", "chase"], domains: ["chase.com", "jpmorganchase.com", "jpmorgan.com"], common: true },
  { brand: "Citibank", tokens: ["citibank", "citigroup", "citi"], domains: ["citi.com", "citibank.com", "citigroup.com"] },
  { brand: "Bank of America", tokens: ["bankofamerica", "bofa"], domains: ["bankofamerica.com", "bofa.com"] },
  { brand: "Wells Fargo", tokens: ["wellsfargo"], domains: ["wellsfargo.com"] },
  { brand: "U.S. Bank", tokens: ["usbank"], domains: ["usbank.com"] },
  { brand: "HSBC", tokens: ["hsbc"], domains: ["hsbc.com", "hsbc.co.uk"] },
  { brand: "Barclays", tokens: ["barclays"], domains: ["barclays.com", "barclays.co.uk"] },
  { brand: "Revolut", tokens: ["revolut"], domains: ["revolut.com"] },
  { brand: "Coinbase", tokens: ["coinbase"], domains: ["coinbase.com"] },
  { brand: "Google", tokens: ["google"], domains: ["google.com", "googleapis.com"] },
  { brand: "Microsoft", tokens: ["microsoft"], domains: ["microsoft.com", "azure.com"] },
  { brand: "Apple", tokens: ["apple"], domains: ["apple.com"], common: true },
  { brand: "Amazon", tokens: ["amazon"], domains: ["amazon.com", "amazonaws.com"] },
  { brand: "OpenAI", tokens: ["openai"], domains: ["openai.com"] },
  { brand: "Anthropic", tokens: ["anthropic"], domains: ["anthropic.com", "claude.ai"] },
  { brand: "Salesforce", tokens: ["salesforce"], domains: ["salesforce.com"] },
  { brand: "Shopify", tokens: ["shopify"], domains: ["shopify.com"] },
  { brand: "GitHub", tokens: ["github"], domains: ["github.com", "githubusercontent.com"] }
];

const MULTI_TLD = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.in", "co.jp", "co.nz", "com.br", "com.mx", "co.za", "com.sg", "com.cn"]);
/** The registrable domain of a host (example.co.uk, not shop.example.co.uk): an approximation without the public suffix list. */
export function registrableDomain(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, ""); const parts = h.split(".");
  if (/^\d+(\.\d+){3}$/.test(h) || parts.length <= 2) return h;
  return MULTI_TLD.has(parts.slice(-2).join(".")) ? parts.slice(-3).join(".") : parts.slice(-2).join(".");
}
const hostOf = (u: unknown): string | undefined => { try { return typeof u === "string" ? new URL(u).hostname.toLowerCase() : undefined; } catch { return undefined; } };
const isLocal = (h: string) => h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".localhost");

export interface CardFinding { id: string; severity: "high" | "medium" | "low"; title: string; detail: string; fix: string }
export interface CardSignatureCheck { count: number; verified: number; failed: number; unchecked: number; notes: string[]; /** where each verified signature's key came from */ keyFrom?: ("card" | string)[] }
export interface AgentCardReport {
  saktumAgentCardCheck: "0.1"; source: string; servedFrom?: string; name: string; provider?: string; url?: string;
  grade: "A" | "B" | "C" | "D" | "F"; score: number; findings: CardFinding[]; signatures: CardSignatureCheck; brand?: { claimed: string; domainMatches: boolean };
}
export interface JwkSet { keys: (JsonWebKeyInput["key"] & { kid?: string })[] }

/** Verify the card's JWS signatures (A2A: detached JWS over the RFC 8785 canonical card without its `signatures`).
 *  Keys come from the signature's header (`jwk`) or from a key set the caller fetched from its `jku`. */
export function verifyCardSignatures(card: Record<string, unknown>, keySets: Record<string, JwkSet> = {}): CardSignatureCheck {
  const sigs = Array.isArray(card.signatures) ? (card.signatures as { protected?: string; signature?: string }[]) : [];
  const out: CardSignatureCheck = { count: sigs.length, verified: 0, failed: 0, unchecked: 0, notes: [] };
  if (!sigs.length) return out;
  const { signatures: _s, ...body } = card;
  const payload = Buffer.from(canonicalize(body)).toString("base64url");
  for (const s of sigs) {
    let header: { alg?: string; kid?: string; jku?: string; jwk?: Record<string, unknown> };
    try { header = JSON.parse(Buffer.from(String(s.protected ?? ""), "base64url").toString("utf8")); } catch { out.failed++; out.notes.push("a signature header is not valid JSON"); continue; }
    const jwk = header.jwk ?? (header.jku ? keySets[header.jku]?.keys.find((k) => !header.kid || k.kid === header.kid) : undefined);
    if (!jwk) { out.unchecked++; out.notes.push(header.jku ? `the signing key at ${sanitizeText(header.jku, 80)} could not be read` : "the signature names no key (no jwk or jku)"); continue; }
    try {
      const key = createPublicKey({ key: jwk as JsonWebKeyInput["key"], format: "jwk" });
      const data = Buffer.from(`${s.protected}.${payload}`), sig = Buffer.from(String(s.signature ?? ""), "base64url");
      const alg = String(header.alg ?? "");
      const ok = alg === "EdDSA" ? cryptoVerify(null, data, key, sig)
        : alg === "ES256" ? cryptoVerify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig)
        : alg === "ES384" ? cryptoVerify("sha384", data, { key, dsaEncoding: "ieee-p1363" }, sig)
        : alg === "RS256" ? cryptoVerify("sha256", data, key, sig)
        : alg === "PS256" ? cryptoVerify("sha256", data, { key, padding: 6, saltLength: 32 }, sig) : undefined;
      if (ok === undefined) { out.unchecked++; out.notes.push(`unsupported algorithm ${sanitizeText(alg, 20)}`); }
      else if (ok) { out.verified++; (out.keyFrom ??= []).push(header.jwk ? "card" : String(header.jku)); } else { out.failed++; out.notes.push("a signature does not match the card"); }
    } catch { out.failed++; out.notes.push("a signing key could not be used"); }
  }
  return out;
}

/** Ordinary words one letter from a brand, never treated as look-alikes. */
const COMMON_WORDS = new Set(["strips", "stripes", "striped", "goggles", "chased", "chaser", "amazed"]);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Which brand a name or organisation claims, if any (common-word brands count only as a whole word at the start). */
export function brandClaimed(...texts: (string | undefined)[]): (typeof AGENT_BRANDS)[number] | undefined {
  for (const t of texts.filter((x): x is string => typeof x === "string" && x.length > 0)) {
    const n = norm(t), w = words(t);
    for (const b of AGENT_BRANDS) for (const tok of b.tokens) {
      if (b.common || tok.length <= 4 ? w[0] === tok || (w.length <= 2 && w.includes(tok)) : n.includes(tok)) return b;
    }
  }
  return undefined;
}
/** A name one typo from a brand (not the brand itself): `paypa1`, `stirpe`, `citibnak`. */
export function brandLookalike(...texts: (string | undefined)[]): { brand: string; seen: string } | undefined {
  for (const t of texts.filter((x): x is string => typeof x === "string" && x.length > 0)) {
    const cands = [...words(t), norm(t)].map((x) => x.replace(/0/g, "o").replace(/1/g, "l"));
    const raw = [...words(t), norm(t)];
    for (const b of AGENT_BRANDS) for (const tok of b.tokens) {
      if (tok.length < 6) continue;            // short brand words (visa, citi, apple) collide with ordinary words
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i]!; if (c === tok && raw[i] === tok) continue;
        if (c.length < 6 || Math.abs(c.length - tok.length) > 2 || COMMON_WORDS.has(c)) continue;
        const d = c === tok ? 1 : levenshtein(c, tok);   // digit-for-letter swaps (paypa1) count as a look-alike
        if (d >= 1 && d <= (tok.length >= 10 ? 2 : 1)) return { brand: b.brand, seen: sanitizeText(raw[i]!, 40) };
      }
    }
  }
  return undefined;
}

/** Grade an agent card. `servedFrom` is the address it was fetched from (after redirects); absent for a local file. */
export function checkAgentCard(card: unknown, o: { source: string; servedFrom?: string; signatures?: CardSignatureCheck }): AgentCardReport {
  const findings: CardFinding[] = []; const add = (f: CardFinding) => findings.push(f);
  const c = (card && typeof card === "object" && !Array.isArray(card) ? card : {}) as Record<string, unknown>;
  const name = typeof c.name === "string" ? sanitizeText(c.name, 120) : "";
  const provider = c.provider && typeof c.provider === "object" ? (c.provider as Record<string, unknown>) : undefined;
  const org = typeof provider?.organization === "string" ? sanitizeText(provider.organization, 120) : undefined;
  // A2A 0.3 cards give one endpoint in `url` (plus additionalInterfaces); A2A 1.0 cards list them in supportedInterfaces.
  const ifaceUrls = ["supportedInterfaces", "additionalInterfaces"].flatMap((k) => Array.isArray(c[k]) ? (c[k] as unknown[]).map((i) => (i && typeof i === "object" ? (i as Record<string, unknown>).url : undefined)) : []);
  const endpoints = [c.url, ...ifaceUrls].filter((u): u is string => typeof u === "string" && u.length > 0).map((u) => sanitizeText(u, 300)).slice(0, 20);
  const url = endpoints.find((u) => /^https?:\/\//i.test(u)) ?? endpoints[0];
  if (!card || typeof card !== "object" || Array.isArray(card)) add({ id: "CARD-NOT-A-CARD", severity: "high", title: "Not an agent card", detail: "The document is not a JSON object.", fix: "Serve the agent card as JSON at /.well-known/agent-card.json" });
  const missing = ["name", "url", "version", "skills"].filter((k) => k === "url" ? !endpoints.length : c[k] === undefined).map((k) => k === "url" ? "url or supportedInterfaces" : k);
  if (missing.length) add({ id: "CARD-MISSING-FIELDS", severity: missing.includes("name") || missing.includes("url or supportedInterfaces") ? "medium" : "low", title: "Required fields missing", detail: `Missing: ${missing.join(", ")}.`, fix: "Fill in the card's required fields (name, an endpoint, version, skills)" });
  const served = o.servedFrom ? hostOf(o.servedFrom) : undefined, servedDomain = served ? registrableDomain(served) : undefined;
  if (o.servedFrom && /^http:\/\//i.test(o.servedFrom) && served && !isLocal(served)) add({ id: "CARD-HTTP", severity: "high", title: "Served without TLS", detail: "Anyone on the network path could change the card.", fix: "Serve the card over https" });
  const urlHost = hostOf(url), provHost = hostOf(provider?.url);
  if (servedDomain && urlHost && registrableDomain(urlHost) !== servedDomain && !isLocal(urlHost)) add({ id: "CARD-URL-MISMATCH", severity: "medium", title: "Endpoint on another domain", detail: `The card is served from ${servedDomain} but sends callers to ${registrableDomain(urlHost)}.`, fix: "Serve the card from the domain of the endpoint it names, or sign it" });
  if (servedDomain && served && !isLocal(served) && provHost && registrableDomain(provHost) !== servedDomain) add({ id: "CARD-PROVIDER-MISMATCH", severity: "medium", title: "Provider on another domain", detail: `The provider's address is on ${registrableDomain(provHost)}, the card on ${servedDomain}.`, fix: "Publish the card from the provider's own domain" });
  const plain = endpoints.find((u) => /^http:\/\//i.test(u) && !isLocal(hostOf(u) ?? "localhost"));
  if (plain) add({ id: "CARD-ENDPOINT-HTTP", severity: "high", title: "Endpoint without TLS", detail: `Calls to ${sanitizeText(plain, 120)} would travel unencrypted; anyone on the path could read or change them.`, fix: "Publish an https endpoint" });
  if (!servedDomain && urlHost && provHost && !isLocal(urlHost) && registrableDomain(urlHost) !== registrableDomain(provHost)) add({ id: "CARD-PROVIDER-MISMATCH", severity: "medium", title: "Provider on another domain", detail: `The endpoint is on ${registrableDomain(urlHost)} but the provider's address is on ${registrableDomain(provHost)}.`, fix: "Check the provider really runs this agent; serve the card and endpoint from the provider's domain" });
  const claimed = brandClaimed(name, org);
  let brand: AgentCardReport["brand"];
  if (claimed) {
    const homes = [servedDomain, urlHost && registrableDomain(urlHost)].filter((x): x is string => Boolean(x));
    const matches = homes.length > 0 && homes.every((d) => claimed.domains.some((bd) => d === bd || d.endsWith(`.${bd}`)));
    brand = { claimed: claimed.brand, domainMatches: matches };
    if (!matches) add({ id: "CARD-BRAND-CLAIM", severity: "high", title: `Claims ${claimed.brand} without proof`, detail: `Its name or provider uses ${claimed.brand}, but it is ${homes.length ? `served from ${homes.join(" and ")}` : "not served from any domain"}, not one of ${claimed.brand}'s (${claimed.domains.join(", ")}).`, fix: `Do not trust it as ${claimed.brand} unless ${claimed.brand} confirms it from its own domain` });
  }
  const look = brandLookalike(name, org);
  if (look && look.brand !== claimed?.brand) add({ id: "CARD-BRAND-LOOKALIKE", severity: "high", title: `Name imitates ${look.brand}`, detail: `"${look.seen}" is one typo away from ${look.brand}.`, fix: "Treat it as unknown; check the publisher before any call" });
  const sig = o.signatures ?? { count: 0, verified: 0, failed: 0, unchecked: 0, notes: [] };
  if (sig.failed) add({ id: "CARD-SIGNATURE-INVALID", severity: "high", title: "Signature does not verify", detail: sig.notes.join("; "), fix: "Do not trust the card; ask the publisher to re-sign it" });
  else if (!sig.count) add({ id: "CARD-UNSIGNED", severity: "medium", title: "Not signed", detail: "Signing is optional in A2A; an unsigned card cannot prove who published it.", fix: "Ask the publisher to sign the card (JWS) with a key on its own domain" });
  else if (sig.verified && (sig.keyFrom ?? []).every((k) => k === "card")) add({ id: "CARD-KEY-IN-CARD", severity: "low", title: "Signed with a key the card carries itself", detail: "That proves the card was not changed after signing, not who published it.", fix: "Sign with a key published on the provider's own domain (jku)" });
  else if (sig.verified && servedDomain && (sig.keyFrom ?? []).some((k) => k !== "card" && hostOf(k) && registrableDomain(hostOf(k)!) !== servedDomain)) add({ id: "CARD-KEY-OTHER-DOMAIN", severity: "medium", title: "Signing key on another domain", detail: "The key that signed the card is published on a different domain from the card.", fix: "Publish the signing key on the card's own domain" });
  else if (!sig.verified) add({ id: "CARD-SIGNATURE-UNCHECKED", severity: "low", title: "Signed, but not checked", detail: sig.notes.join("; ") || "The signing key could not be read.", fix: "Publish the signing key where the signature points (jku)" });
  if (o.servedFrom && !/\/\.well-known\/agent(-card)?\.json(\?|$)/.test(o.servedFrom)) add({ id: "CARD-NOT-WELL-KNOWN", severity: "low", title: "Not at the well-known address", detail: "Agents find cards at /.well-known/agent-card.json; this one was elsewhere.", fix: "Also serve the card at /.well-known/agent-card.json" });
  const w = { high: 30, medium: 12, low: 4 } as const;
  const score = Math.max(0, 100 - findings.reduce((a, f) => a + w[f.severity], 0));
  const highs = findings.filter((f) => f.severity === "high").length;
  const grade = highs >= 2 || score < 40 ? "F" : highs === 1 ? "D" : score < 75 ? "C" : score < 92 ? "B" : "A";
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return { saktumAgentCardCheck: "0.1", source: sanitizeText(o.source, 300), ...(o.servedFrom ? { servedFrom: sanitizeText(o.servedFrom, 300) } : {}), name: name || "(no name)",
    ...(org ? { provider: org } : {}), ...(url ? { url } : {}), grade, score, findings: findings.sort((a, b) => rank[a.severity] - rank[b.severity]), signatures: sig, ...(brand ? { brand } : {}) };
}
/** Whether a card passes for a governed A2A call: no high finding. */
export const cardPasses = (r: AgentCardReport) => !r.findings.some((f) => f.severity === "high");
