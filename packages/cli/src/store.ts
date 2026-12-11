// The evidence store (v0.24): every view (team view, agent registry, saktum ui, vault) reads and writes receipt logs
// through this interface, so a shared store for a team (SQLite) or a hosted service (Postgres and object storage) can
// be added without touching the views. Files are the only backend today: JSON lines in each repository and wherever
// a proxy or gateway writes. JSON lines also stay the export format of every future backend.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ReceiptLogEntry } from "@saktum/testkit-core";
import { readVerifiedLog } from "./logcache.js";
import { appendReceiptLocked, lastLogEntry } from "./hooks.js";

/** One receipt log. `id` is stable for the life of the log; `repo` names the repository it belongs to, if any. */
export interface EvidenceLog { id: string; repo?: string }
export interface VerifiedLog { entries: ReceiptLogEntry[]; verifiedOk: boolean; errors: string[] }
export interface EvidenceStore {
  readonly kind: "files";
  /** Logs in a repository's receipts folder, or in the given files and folders. */
  list(scope: { repoRoot: string; receipts: string; repo: string } | { paths: string[] }): EvidenceLog[];
  /** A log's entries and whether its chain and every signature verify (only what is new since the last read is checked). */
  read(log: EvidenceLog): VerifiedLog;
  /** Append one entry, built from the log's last entry, under a lock. */
  append(log: EvidenceLog, make: (prev: ReceiptLogEntry | undefined) => ReceiptLogEntry): void;
  /** The last entry, without reading the whole log. */
  last(log: EvidenceLog): ReceiptLogEntry | undefined;
}

const jsonl = (p: string) => (existsSync(p) && statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join(p, f)) : [p]);

export class FileStore implements EvidenceStore {
  readonly kind = "files" as const;
  list(scope: { repoRoot: string; receipts: string; repo: string } | { paths: string[] }): EvidenceLog[] {
    if ("paths" in scope) return scope.paths.flatMap(jsonl).filter((f) => existsSync(f)).map((id) => ({ id }));
    const dir = join(scope.repoRoot, scope.receipts.replace(/^\.\//, ""));
    return existsSync(dir) ? jsonl(dir).map((id) => ({ id, repo: scope.repo })) : [];
  }
  read(log: EvidenceLog): VerifiedLog { return readVerifiedLog(log.id); }
  append(log: EvidenceLog, make: (prev: ReceiptLogEntry | undefined) => ReceiptLogEntry): void { appendReceiptLocked(resolve(log.id), make); }
  last(log: EvidenceLog): ReceiptLogEntry | undefined { return lastLogEntry(log.id); }
}

let current: EvidenceStore | undefined;
/** The store in use. SAKTUM_STORE selects the backend; "files" is the only one today. */
export function evidenceStore(): EvidenceStore {
  if (current) return current;
  const kind = process.env.SAKTUM_STORE ?? "files";
  if (kind !== "files") throw new Error(`SAKTUM_STORE=${kind} is not available in this version; use files (the default).`);
  return (current = new FileStore());
}
