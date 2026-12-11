// v0.18: govern agent-to-agent (A2A) calls. An HTTP reverse proxy in front of a peer agent's A2A endpoint:
// every JSON-RPC call is decided against an allow-list of methods and a secret guard, forwarded with bounded input,
// and recorded as a signed receipt (protocol "a2a").
import { createServer } from "node:http";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { canonicalize, sha256Tag, signDocument, verifyDocument, type SigningKey } from "@saktum/sign";
import { chainEntry, findSecret, parseReceiptLog, signReceipt, type ReceiptLogEntry } from "@saktum/testkit-core";
import { lastLogEntry } from "./v021cmd.js";

/** v0.19: a signed proof for an A2A request: the caller's key signs the body's hash and a timestamp. */
export function a2aProof(body: string, key: SigningKey) {
  return Buffer.from(JSON.stringify(signDocument({ a2aProofFormat: "0.1", bodyHash: sha256Tag(body), ts: Date.now() }, key))).toString("base64url");
}
const HOP = new Set(["host", "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "content-length", "accept-encoding", "content-encoding"]);
/** v0.24: the peer's agent card as callers of this proxy should see it: the JSON-RPC endpoint is the proxy, transports
 *  the proxy does not govern (HTTP+JSON, gRPC) are removed so nothing bypasses it, and signatures (which the rewrite
 *  invalidates) are dropped; the x-saktum-card header says so. Works for A2A 1.0 (supportedInterfaces) and 0.3 (url). */
export function proxiedCard(card: Record<string, unknown>, publicUrl: string): Record<string, unknown> {
  const c: Record<string, unknown> = { ...card }; delete c.signatures;
  if (Array.isArray(c.supportedInterfaces)) {
    const rpc = (c.supportedInterfaces as Record<string, unknown>[]).filter((i) => String(i.protocolBinding ?? i.transport ?? "").toUpperCase().replace(/[^A-Z]/g, "") === "JSONRPC");
    c.supportedInterfaces = (rpc.length ? rpc : [{ protocolBinding: "JSONRPC", protocolVersion: "1.0" }]).slice(0, 1).map((i) => ({ ...i, url: publicUrl }));
  }
  if ("url" in c || !("supportedInterfaces" in c)) { c.url = publicUrl; if ("preferredTransport" in c) c.preferredTransport = "JSONRPC"; }
  if (Array.isArray(c.additionalInterfaces)) c.additionalInterfaces = (c.additionalInterfaces as Record<string, unknown>[]).filter((i) => String(i.transport ?? "").toUpperCase() === "JSONRPC").map((i) => ({ ...i, url: publicUrl }));
  return c;
}
export function a2aProxy(o: { upstream: string; port: number; publicUrl?: string; allowMethods: string[]; key: SigningKey; agent?: string; receipts: string; maxBytes?: number; requireSigned?: string[]; signOutbound?: boolean; /** v0.24: the peer's agent card check */ card?: { mode: "warn" | "deny"; passes: boolean; summary: string } }) {
  const seen = new Set<string>();
  const max = o.maxBytes ?? 5_000_000;
  let prev = lastLogEntry(o.receipts);
  const record = (method: string, params: unknown, outcome: "allow" | "deny" | "error", reason: string, code: string) => {
    const receipt = signReceipt({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "a2a", operation: method, tool: method, caller: { ...(o.agent ? { agent: o.agent } : {}) },
      target: { service: o.upstream }, argumentsHash: sha256Tag(canonicalize(params ?? null)), timestamp: new Date().toISOString() }, outcome, reason, issuedAt: new Date().toISOString() }, o.key);
    const e: ReceiptLogEntry = chainEntry(prev, receipt, { status: outcome === "allow" ? "ok" : outcome === "deny" ? "blocked" : "error", code } as never);
    appendFileSync(o.receipts, JSON.stringify(e) + "\n"); prev = e;
  };
  const fwdHeaders = (h: NodeJS.Dict<string | string[]>) => Object.fromEntries(Object.entries(h).filter(([k, v]) => v !== undefined && !HOP.has(k.toLowerCase()) && k.toLowerCase() !== "x-saktum-proof").map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]));
  const backHeaders = (h: Headers) => { const out: Record<string, string> = {}; h.forEach((v, k) => { if (!HOP.has(k.toLowerCase())) out[k] = v; }); return out; };
  const srv = createServer(async (req, res) => {
    if (req.method === "GET" && /^\/\.well-known\/(agent-card|agent)\.json(\?.*)?$/.test(req.url ?? "")) { // v0.24: the peer's card, pointing at this proxy
      try {
        const base = new URL(o.upstream); let up = await fetch(new URL("/.well-known/agent-card.json", base), { signal: AbortSignal.timeout(10_000) });
        if (!up.ok) up = await fetch(new URL("/.well-known/agent.json", base), { signal: AbortSignal.timeout(10_000) });
        const text = await up.text(); if (!up.ok || text.length > 512_000) throw new Error(`card not available (${up.status})`);
        const card = proxiedCard(JSON.parse(text) as Record<string, unknown>, o.publicUrl ?? `http://127.0.0.1:${o.port}`);
        res.writeHead(200, { "content-type": "application/json", "cache-control": up.headers.get("cache-control") ?? "public, max-age=300", ...(up.headers.get("etag") ? { etag: up.headers.get("etag")! } : {}), "x-saktum-card": "rewritten: endpoint is this proxy; other transports and signatures removed" }).end(JSON.stringify(card));
      } catch (e) { res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: `Saktum could not read the peer's agent card: ${String((e as Error).message).slice(0, 120)}` })); }
      return;
    }
    if (req.method !== "POST") { res.writeHead(405, { allow: "POST, GET" }).end(); return; }
    const chunks: Buffer[] = []; let size = 0;
    for await (const c of req) { size += (c as Buffer).length; if (size > max) { res.writeHead(413).end(); return; } chunks.push(c as Buffer); }
    let msg: { id?: unknown; method?: string; params?: unknown } = {};
    try { msg = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })); return; }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } })); return; }
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const method = String(msg.method ?? ""), reply = (body: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };
    if (o.requireSigned?.length) { // v0.19: the peer must prove it is an allowed agent (fresh, unreplayed, body-bound)
      let ok = false; const h = String(req.headers["x-saktum-proof"] ?? "");
      try { const doc = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { bodyHash: string; ts: number; signature?: { sig?: string } }; const v = verifyDocument(doc as never);
        const fresh = Math.abs(Date.now() - doc.ts) < 300_000, sigId = JSON.stringify(doc.signature);
        ok = v.valid && !!v.kid && o.requireSigned.includes(v.kid) && doc.bodyHash === sha256Tag(rawBody) && fresh && !seen.has(sigId);
        if (ok) { seen.add(sigId); if (seen.size > 5000) seen.delete(seen.values().next().value as string); } } catch { ok = false; }
      if (!ok) { record(method, msg.params, "deny", "the caller did not prove it is an allowed agent (missing, invalid, stale or replayed proof)", "unauthenticated-caller");
        return reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: "Blocked by Saktum (unauthenticated-caller): sign the request with an allowed agent key" } }); } }
    if (o.card && !o.card.passes && o.card.mode === "deny") { record(method, msg.params, "deny", `the peer's ${o.card.summary}`, "agent-card-failed");
      return reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: `Blocked by Saktum (agent-card-failed): ${o.card.summary}` } }); }
    if (!o.allowMethods.includes(method) && !o.allowMethods.includes("*")) { record(method, msg.params, "deny", `the A2A method ${method} is not allowed`, "not-in-mandate");
      return reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: `Blocked by Saktum (not-in-mandate): the A2A method ${method} is not allowed` } }); }
    const secret = findSecret(JSON.stringify(msg.params ?? "")); if (secret) { record(method, msg.params, "deny", `a secret (${secret}) was in the message`, "secret-in-arguments");
      return reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: `Blocked by Saktum (secret-in-arguments): remove the ${secret} from the message` } }); }
    try {
      const outBody = JSON.stringify(msg);
      const up = await fetch(o.upstream, { method: "POST", body: outBody, headers: { ...fwdHeaders(req.headers), "content-type": "application/json", "accept-encoding": "identity", ...(o.signOutbound ? { "x-saktum-proof": a2aProof(outBody, o.key) } : {}) } });
      const ctype = up.headers.get("content-type") ?? "application/json";
      if (/text\/event-stream/i.test(ctype) && up.body) { // v0.24: streaming replies pass through as they arrive
        record(method, msg.params, "allow", `allowed A2A method (streamed)${o.card ? ` (peer ${o.card.summary})` : ""}`, "ok");
        res.writeHead(up.status, { ...backHeaders(up.headers), "content-type": ctype, "cache-control": "no-cache" });
        for await (const chunk of up.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
        res.end(); return;
      }
      const text = await up.text(); if (text.length > max) throw new Error("peer reply too large");
      record(method, msg.params, "allow", `allowed A2A method${o.card ? ` (peer ${o.card.summary})` : ""}`, "ok"); res.writeHead(up.status, { ...backHeaders(up.headers), "content-type": ctype }).end(text);
    } catch (e) { record(method, msg.params, "error", String((e as Error).message).slice(0, 120), "upstream-error"); reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "peer unreachable" } }, 502); }
  });
  return new Promise<typeof srv>((ok) => srv.listen(o.port, "127.0.0.1", () => ok(srv)));
}
