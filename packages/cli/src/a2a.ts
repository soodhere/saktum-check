// v0.18: govern agent-to-agent (A2A) calls. An HTTP reverse proxy in front of a peer agent's A2A endpoint:
// every JSON-RPC call is decided against an allow-list of methods and a secret guard, forwarded with bounded input,
// and recorded as a signed receipt (protocol "a2a").
import { createServer } from "node:http";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { canonicalize, sha256Tag, type SigningKey } from "@saktum/sign";
import { chainEntry, findSecret, parseReceiptLog, signReceipt, type ReceiptLogEntry } from "@saktum/testkit-core";

export function a2aProxy(o: { upstream: string; port: number; allowMethods: string[]; key: SigningKey; agent?: string; receipts: string; maxBytes?: number }) {
  const max = o.maxBytes ?? 5_000_000;
  let prev = existsSync(o.receipts) ? parseReceiptLog(readFileSync(o.receipts, "utf8")).pop() : undefined;
  const record = (method: string, params: unknown, outcome: "allow" | "deny" | "error", reason: string, code: string) => {
    const receipt = signReceipt({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "a2a", operation: method, tool: method, caller: { ...(o.agent ? { agent: o.agent } : {}) },
      target: { service: o.upstream }, argumentsHash: sha256Tag(canonicalize(params ?? null)), timestamp: new Date().toISOString() }, outcome, reason, issuedAt: new Date().toISOString() }, o.key);
    const e: ReceiptLogEntry = chainEntry(prev, receipt, { status: outcome === "allow" ? "ok" : outcome === "deny" ? "blocked" : "error", code } as never);
    appendFileSync(o.receipts, JSON.stringify(e) + "\n"); prev = e;
  };
  const srv = createServer(async (req, res) => {
    const chunks: Buffer[] = []; let size = 0;
    for await (const c of req) { size += (c as Buffer).length; if (size > max) { res.writeHead(413).end(); return; } chunks.push(c as Buffer); }
    let msg: { id?: unknown; method?: string; params?: unknown } = {};
    try { msg = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { res.writeHead(400).end(); return; }
    const method = String(msg.method ?? ""), reply = (body: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };
    if (!o.allowMethods.includes(method) && !o.allowMethods.includes("*")) { record(method, msg.params, "deny", `the A2A method ${method} is not allowed`, "not-in-mandate");
      return reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: `Blocked by Saktum (not-in-mandate): the A2A method ${method} is not allowed` } }); }
    const secret = findSecret(JSON.stringify(msg.params ?? "")); if (secret) { record(method, msg.params, "deny", `a secret (${secret}) was in the message`, "secret-in-arguments");
      return reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32001, message: `Blocked by Saktum (secret-in-arguments): remove the ${secret} from the message` } }); }
    try {
      const up = await fetch(o.upstream, { method: "POST", body: JSON.stringify(msg), signal: AbortSignal.timeout(30_000), headers: { "content-type": "application/json", "accept-encoding": "identity" } });
      const text = await up.text(); if (text.length > max) throw new Error("peer reply too large");
      record(method, msg.params, "allow", "allowed A2A method", "ok"); res.writeHead(up.status, { "content-type": up.headers.get("content-type") ?? "application/json" }).end(text);
    } catch (e) { record(method, msg.params, "error", String((e as Error).message).slice(0, 120), "upstream-error"); reply({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "peer unreachable" } }, 502); }
  });
  return new Promise<typeof srv>((ok) => srv.listen(o.port, "127.0.0.1", () => ok(srv)));
}
