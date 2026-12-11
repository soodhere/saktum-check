// Signed receipts for every agent tool call (v0.4 preview of the gateway). Each receipt is an instance of the receipt
// contract (contracts/receipt.schema.json), signed by the agent side; the log wraps receipts in a hash chain so any
// edit, deletion or reordering is detected. Bilateral receipts (co-signed by the server side) need the gateway.
import { canonicalize, sha256Tag, signDocument, verifyDocument, type Signature, type SigningKey } from "@saktum/sign";

export interface Receipt {
  receiptFormat: "0.1";
  envelope: { envelopeFormat: "0.1"; id: string; protocol: "mcp" | "a2a" | "http" | "agent-tool"; operation: string; tool: string; caller: { agent?: string; onBehalfOf?: string }; target: { service: string; version?: string }; argumentsHash: string; timestamp: string; context?: Record<string, unknown> };
  outcome: "allow" | "deny" | "error"; reason?: string; issuedAt: string; signatures: Signature[];
}
export interface ReceiptLogEntry { seq: number; receipt: Receipt; result: { outputDigest?: string; flags?: string[]; onBehalfOf?: string; handoffFrom?: string; cluster?: string; bom?: { checks: string[]; decidedBy: string; mandate?: string }; status: "ok" | "tool-error" | "protocol-error" | "blocked" | "no-response"; latencyMs?: number; destructive?: boolean; code?: string; values?: Record<string, string | number>;
    rationale?: { evaluated: { rule: string; ok: boolean }[]; preferences: string[]; flags: string[] }; metering?: { agreement: string; tokens: number; balance: number } }; prevHash: string; entryHash: string }
export const RECEIPTS_GENESIS = "sha256:genesis";

export const argumentsHash = (args: unknown) => sha256Tag(canonicalize(args ?? {}));

export function signReceipt(r: Omit<Receipt, "signatures">, key: SigningKey): Receipt {
  const s = signDocument(r, key) as Omit<Receipt, "signatures"> & { signature: Signature };
  const { signature, ...rest } = s;
  return { ...(rest as Omit<Receipt, "signatures">), signatures: [signature] };
}
export function verifyReceipt(r: Receipt): boolean {
  const { signatures, ...rest } = r;
  return signatures.length > 0 && signatures.every((sig) => verifyDocument({ ...rest, signature: sig }).valid);
}

const entryHashOf = (e: Omit<ReceiptLogEntry, "entryHash">) => sha256Tag(canonicalize(e));
export function chainEntry(prev: { seq: number; entryHash: string } | undefined, receipt: Receipt, result: ReceiptLogEntry["result"]): ReceiptLogEntry {
  const base = { seq: (prev?.seq ?? 0) + 1, receipt, result, prevHash: prev?.entryHash ?? RECEIPTS_GENESIS };
  return { ...base, entryHash: entryHashOf(base) };
}
export function parseReceiptLog(text: string): ReceiptLogEntry[] { return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as ReceiptLogEntry); }

export function verifyReceiptLog(entries: ReceiptLogEntry[]): { ok: boolean; count: number; errors: string[] } {
  return verifyReceiptChain(entries);
}
/** v0.24: verify entries that continue a log whose verified part ends at `after` (seq and entryHash of its last entry).
 *  With no `after`, the entries must start the log. Same checks and messages as verifying the whole log. */
export function verifyReceiptChain(entries: ReceiptLogEntry[], after?: { seq: number; entryHash: string }): { ok: boolean; count: number; errors: string[] } {
  const errors: string[] = [];
  let prev = after?.entryHash ?? RECEIPTS_GENESIS; const base0 = after?.seq ?? 0;
  entries.forEach((e, j) => { const i = base0 + j;
    if (e.seq !== i + 1) errors.push(`receipt ${i + 1}: sequence ${e.seq}, expected ${i + 1}`);
    if (e.prevHash !== prev) errors.push(`receipt ${e.seq}: chain broken`);
    const { entryHash, ...base } = e;
    if (entryHashOf(base) !== entryHash) errors.push(`receipt ${e.seq}: contents changed after it was recorded`);
    if (!verifyReceipt(e.receipt)) errors.push(`receipt ${e.seq}: signature not valid`);
    prev = entryHash;
  });
  return { ok: errors.length === 0, count: entries.length, errors };
}

/** The path, not the answer: what the agent called, how often, in what order, and what stands out. */
export function summariseReceipts(entries: ReceiptLogEntry[]) {
  const byTool = new Map<string, number>(), repeats = new Map<string, number>();
  for (const e of entries) {
    byTool.set(e.receipt.envelope.tool, (byTool.get(e.receipt.envelope.tool) ?? 0) + 1);
    const k = `${e.receipt.envelope.target.service}/${e.receipt.envelope.tool}/${e.receipt.envelope.argumentsHash}`;
    repeats.set(k, (repeats.get(k) ?? 0) + 1);
  }
  const lat = entries.map((e) => e.result.latencyMs ?? 0).filter((x) => x > 0);
  return {
    calls: entries.length, agents: [...new Set(entries.map((e) => e.receipt.envelope.caller.agent ?? "unidentified"))],
    servers: [...new Set(entries.map((e) => e.receipt.envelope.target.service))],
    byTool: [...byTool].sort((a, b) => b[1] - a[1]).map(([tool, count]) => ({ tool, count })),
    denied: entries.filter((e) => e.receipt.outcome === "deny").length, errors: entries.filter((e) => e.result.status !== "ok" && e.result.status !== "blocked").length,
    destructiveAllowed: entries.filter((e) => e.result.destructive && e.receipt.outcome !== "deny").length,
    repeatedIdenticalCalls: [...repeats].filter(([, n]) => n >= 3).map(([k, n]) => ({ call: k.split("/").slice(0, 2).join("/"), times: n })),
    from: entries[0]?.receipt.issuedAt, to: entries[entries.length - 1]?.receipt.issuedAt,
    medianLatencyMs: lat.length ? [...lat].sort((a, b) => a - b)[Math.floor(lat.length / 2)] : undefined,
    order: entries.slice(0, 50).map((e) => e.receipt.envelope.tool),
    byCode: Object.entries(entries.reduce((a, e) => { const k = e.result.code ?? (e.receipt.outcome === "deny" ? "denied" : "ok"); a[k] = (a[k] ?? 0) + 1; return a; }, {} as Record<string, number>)).map(([code, count]) => ({ code, count }))
  };
}

/** v0.16: conformance for any implementation that emits Saktum receipt logs (see docs/RECEIPTS-SPEC.md). */
export function conformReceiptLog(entries: unknown[]): { ok: boolean; checks: { check: string; ok: boolean; detail: string }[] } {
  const iso = (x: unknown) => typeof x === "string" && !Number.isNaN(Date.parse(x)) && /T/.test(x);
  const bad = (name: string, pred: (e: ReceiptLogEntry, i: number) => boolean) => { const f = entries.map((e, i) => ({ e: e as ReceiptLogEntry, i })).filter(({ e, i }) => { try { return !pred(e, i); } catch { return true; } }).map(({ i }) => i + 1); return { check: name, ok: f.length === 0, detail: f.length ? `fails at entry ${f.slice(0, 5).join(", ")}${f.length > 5 ? "..." : ""}` : `${entries.length} entries` }; };
  const checks = [
    { check: "log is not empty", ok: entries.length > 0, detail: `${entries.length} entries` },
    bad("receipt and envelope formats are 0.1", (e) => e.receipt.receiptFormat === "0.1" && e.receipt.envelope.envelopeFormat === "0.1" && ((e.receipt.envelope.protocol === "mcp" && e.receipt.envelope.operation === "tools/call") || (e.receipt.envelope.protocol === "agent-tool" && (e.receipt.envelope.operation === "PreToolUse" || e.receipt.envelope.operation === "PostToolUse")) || (e.receipt.envelope.protocol === "a2a" && Boolean(e.receipt.envelope.operation)))),
    bad("required fields present (id, tool, target, argumentsHash)", (e) => Boolean(e.receipt.envelope.id && e.receipt.envelope.tool && e.receipt.envelope.target?.service) && /^sha256:/.test(e.receipt.envelope.argumentsHash)),
    bad("outcome is allow, deny or error", (e) => ["allow", "deny", "error"].includes(e.receipt.outcome)),
    bad("timestamps are ISO 8601", (e) => iso(e.receipt.issuedAt) && iso(e.receipt.envelope.timestamp)),
    bad("sequence numbers increase by one from 1", (e, i) => e.seq === i + 1),
    bad("every receipt is signed and its signatures verify", (e) => verifyReceipt(e.receipt)),
  ];
  const v = verifyReceiptLog(entries as ReceiptLogEntry[]);
  checks.push({ check: "hash chain links from genesis and every entry hash matches its contents (RFC 8785)", ok: v.ok, detail: v.ok ? `${v.count} entries` : v.errors.slice(0, 3).join("; ") });
  return { ok: checks.every((c) => c.ok), checks };
}
