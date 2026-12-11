// v0.24: receipt logs read by long-running views (saktum ui) are verified once, then only what is appended.
// Each refresh re-hashes the already-verified bytes, so any edit to them (even one that keeps the file's size) is
// caught and the whole log is verified again. One-shot commands (receipts verify) do not use this: they verify all.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseReceiptLog, verifyReceiptChain, type ReceiptLogEntry } from "@saktum/testkit-core";

interface Cached { committed: number; prefixHash: string; entries: ReceiptLogEntry[]; errors: string[] }
const CACHE = new Map<string, Cached>();
export const logCacheStats = { full: 0, incremental: 0, unchanged: 0 };
const hashOf = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Entries and whether the chain and every signature verify, reusing earlier work for this file when its verified part is unchanged. */
export function readVerifiedLog(file: string): { entries: ReceiptLogEntry[]; verifiedOk: boolean; errors: string[] } {
  const buf = readFileSync(file);
  // Only complete lines count: a writer may be part-way through the last one.
  const committed = buf.lastIndexOf(0x0a) + 1;
  const c = CACHE.get(file);
  // One pass: hash the verified part, compare, then extend the same hash over the new bytes.
  const h = c && committed >= c.committed ? createHash("sha256").update(buf.subarray(0, c.committed)) : undefined;
  if (c && h && h.copy().digest("hex") === c.prefixHash) {
    if (committed === c.committed) { logCacheStats.unchanged++; return { entries: c.entries, verifiedOk: c.errors.length === 0, errors: c.errors }; }
    const fresh = parseReceiptLog(buf.subarray(c.committed, committed).toString("utf8"));
    const last = c.entries[c.entries.length - 1];
    const v = verifyReceiptChain(fresh, last ? { seq: last.seq, entryHash: last.entryHash } : undefined);
    const next: Cached = { committed, prefixHash: h.update(buf.subarray(c.committed, committed)).digest("hex"), entries: c.entries.concat(fresh), errors: c.errors.concat(v.errors) };
    CACHE.set(file, next); logCacheStats.incremental++;
    return { entries: next.entries, verifiedOk: next.errors.length === 0, errors: next.errors };
  }
  const entries = parseReceiptLog(buf.subarray(0, committed).toString("utf8"));
  const v = verifyReceiptChain(entries);
  CACHE.set(file, { committed, prefixHash: hashOf(buf.subarray(0, committed)), entries, errors: v.errors }); logCacheStats.full++;
  return { entries, verifiedOk: v.ok, errors: v.errors };
}
export function clearLogCache(): void { CACHE.clear(); }
