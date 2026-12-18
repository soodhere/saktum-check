// Agent hooks, the hot path (v0.24): every coding-agent action runs one of these, so this module loads only the lean
// core (rules, receipts, signing) and none of the check engine, MCP SDK or schema validators. main.ts and entry.ts call
// it; v021cmd.ts and v022cmd.ts re-export its functions for the rest of the CLI.
import { existsSync, mkdirSync, readFileSync, rmdirSync, statSync, appendFileSync, openSync, fstatSync, readSync, closeSync, writeFileSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { loadOrCreateKey } from "@saktum/sign";
import {
  parseRepoRules, decideToolUse, mergeRules, packageInstalls, osvCheck, cursorHookInput, cursorHookOutput, genericHookInput, claudeCodeHookOutput,
  findHiddenInstruction, sanitizeText, signReceipt, chainEntry, argumentsHash, parseReceiptLog, ENGINE_VERSION,
  blockDecision, lastModelOf, modelDecision, validApprovals, transcriptUsage, limitDecision, pauseDecision, recentActions,
  type HookDecision, type HookInput, type RepoRules, type ReceiptLogEntry
} from "@saktum/testkit-core/lean";

/** Where a hook writes: a folder (ends with / or exists as one) holds one log per agent session, so branches never share a chain. */
export function receiptFileFor(root: string, receipts: string, session?: string): string {
  const target = resolve(root, receipts);
  const isDir = /[\\/]$/.test(receipts) || (existsSync(target) && statSync(target).isDirectory());
  if (!isDir) return target;
  const id = (session ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "no-session";
  return join(target, `session-${id}.jsonl`);
}
export const RULES_PATH = join(".saktum", "agents.yml");

/** Find .saktum/agents.yml: the project folder Claude Code names, then the working folder and its parents. */
export function findRules(start: string): { root: string; file: string } | undefined {
  const fromEnv = process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv && existsSync(join(fromEnv, RULES_PATH))) return { root: fromEnv, file: join(fromEnv, RULES_PATH) };
  let d = resolve(start);
  for (let i = 0; i < 40; i++) { if (existsSync(join(d, RULES_PATH))) return { root: d, file: join(d, RULES_PATH) }; const up = dirname(d); if (up === d) break; d = up; }
  return undefined;
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Append one signed, chained receipt under a lock (several agent sessions can write the same log). */
/** The last complete entry of a JSON-lines log, reading backwards from the end in 64 KB steps (never the whole file). */
export function lastLogEntry(file: string): ReceiptLogEntry | undefined {
  if (!existsSync(file)) return undefined;
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size; let end = size, tail = Buffer.alloc(0);
    while (end > 0) {
      const len = Math.min(65_536, end), chunk = Buffer.alloc(len); readSync(fd, chunk, 0, len, end - len); end -= len;
      tail = Buffer.concat([chunk, tail]);
      const lines = tail.toString("utf8").split("\n").filter((l) => l.trim());
      // A line is complete when something precedes it in the buffer, or the buffer reaches the start of the file.
      if (lines.length >= 2 || (end === 0 && lines.length === 1)) { const last = lines.pop()!; return JSON.parse(last) as ReceiptLogEntry; }
    }
    return undefined;
  } finally { closeSync(fd); }
}
export function appendReceiptLocked(file: string, make: (prev: ReceiptLogEntry | undefined) => ReceiptLogEntry): void {
  mkdirSync(dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 10_000) { rmdirSync(lock); continue; } } catch { /* gone */ }
      if (i > 150) throw new Error("the receipt log is locked by another process");
      sleep(20);
    }
  }
  try {
    // v0.24: read only the end of the log to find its last entry, so writing stays as fast at 50 MB as at 5 KB.
    appendFileSync(file, JSON.stringify(make(lastLogEntry(file))) + "\n");
  } finally { try { rmdirSync(lock); } catch { /* best effort */ } }
}

export async function readStdin(timeoutMs = 5000): Promise<string> {
  return new Promise((res) => {
    let data = ""; const t = setTimeout(() => res(data), timeoutMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => { data += c; if (data.length > 2_000_000) { clearTimeout(t); res(data); } });
    process.stdin.on("end", () => { clearTimeout(t); res(data); });
    process.stdin.on("error", () => { clearTimeout(t); res(data); });
  });
}


export interface HookOptions { rules?: string; orgRules?: string; detector?: string; /** v0.23: which agent asks (claude-code, cursor, or the generic hook's --agent), for blocks */ service?: string }
export interface Decided { root: string; rules: RepoRules; d: HookDecision; flags: string[]; model?: string }

/** v0.23: the end of a transcript (the model of the latest message), without reading a large file whole. */
function transcriptTail(path: string | undefined, bytes = 262_144): string {
  if (!path || typeof path !== "string") return "";
  try { const fd = openSync(path, "r"); try { const size = fstatSync(fd).size; const len = Math.min(bytes, size); const buf = Buffer.alloc(len); readSync(fd, buf, 0, len, size - len); return buf.toString("utf8"); } finally { closeSync(fd); } } catch { return ""; }
}
const readJson = (f: string): unknown => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : undefined; } catch { return undefined; } };
export const blocksFile = (root: string) => join(root, ".saktum", "blocked.json");
export const modelApprovalsFile = (root: string) => join(root, ".saktum", "model-approvals.json");

/** Load the repository rules (found from the folder), the organisation baseline (--org-rules or SAKTUM_ORG_RULES), or
 *  both merged. undefined when neither exists (nothing to enforce). Throws with a plain message when a file is invalid. */
/** Parse a rules file, reusing an earlier parse of exactly the same text (v0.24: the YAML parser is the costliest part of a
 *  hook). The cache is keyed by a hash of the file's contents and the engine version, so it can never be stale; it lives
 *  in the user's own ~/.saktum/cache (owner-only), never in a shared temporary folder another user could write to. */
export function parseRulesCached(text: string): RepoRules {
  const key = createHash("sha256").update(ENGINE_VERSION).update("\0").update(text).digest("hex");
  const dir = join(process.env.SAKTUM_CACHE_DIR || join(homedir(), ".saktum", "cache"), "rules"), file = join(dir, `${key}.json`);
  try { return JSON.parse(readFileSync(file, "utf8")) as RepoRules; } catch { /* not cached yet */ }
  const rules = parseRepoRules(text);
  try { mkdirSync(dir, { recursive: true, mode: 0o700 }); const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(rules), { mode: 0o600 }); renameSync(tmp, file); } catch { /* caching is optional */ }
  return rules;
}
export function loadRules(cwd: string, o: HookOptions = {}): { root: string; rules: RepoRules } | undefined {
  const found = o.rules ? { root: cwd, file: o.rules } : findRules(cwd);
  const orgFile = o.orgRules ?? process.env.SAKTUM_ORG_RULES;
  const org = orgFile && existsSync(orgFile) ? parseRulesCached(readFileSync(orgFile, "utf8")) : undefined;
  if (!found && !org) return undefined;
  const repo = found ? parseRulesCached(readFileSync(found.file, "utf8")) : undefined;
  return { root: found?.root ?? cwd, rules: repo && org ? mergeRules(org, repo) : (repo ?? org)! };
}

/** The full decision: rules, then (only ever tightening) exact-version vulnerability lookups and detector signals. */
/** v0.26: the pause file (saktum pilot pause): every agent action in the repository waits for a person, or is refused. */
export const pauseFile = (root: string) => join(root, ".saktum", "pause.json");
/** The last entries of a receipt log (at most the final 1 MB), for counting this session's recent actions. */
export function logTail(file: string, bytes = 1_048_576): ReceiptLogEntry[] {
  if (!existsSync(file)) return [];
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size, len = Math.min(bytes, size), buf = Buffer.alloc(len); readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString("utf8").split("\n"); if (len < size) lines.shift();
    return lines.flatMap((l) => { if (!l.trim()) return []; try { return [JSON.parse(l) as ReceiptLogEntry]; } catch { return []; } });
  } finally { closeSync(fd); }
}

export async function decideHook(input: HookInput, o: HookOptions = {}): Promise<Decided | undefined> {
  const cwd = input.cwd ?? process.cwd();
  let loaded: { root: string; rules: RepoRules } | undefined;
  try { loaded = loadRules(cwd, o); }
  catch (e) { return { root: cwd, rules: undefined as unknown as RepoRules, d: { decision: "ask", reason: `the repository rules could not be read (${sanitizeText((e as Error).message, 200)}), so a person decides` }, flags: ["rules-unreadable"] }; }
  if (!loaded) return undefined;
  const { root, rules } = loaded;
  let d = decideToolUse(input, rules, root);
  const flags: string[] = [];
  // v0.23: an agent blocked in this repository is refused before anything else is considered.
  if (o.service && input.hook_event_name !== "PostToolUse") { const b = blockDecision(o.service, readJson(blocksFile(root))); if (b.decision === "deny") return { root, rules, d: b, flags: ["agent-blocked"] }; }
  // v0.23: the model behind this action, from the agent's own session record (Claude Code), and whether it is approved.
  const model = input.hook_event_name === "PostToolUse" ? undefined : lastModelOf(transcriptTail(input.transcript_path));
  const tighten = (to: "deny" | "ask", reason: string, rule: string) => { if (d.decision === "deny") return; if (to === "deny" || d.decision === "none") d = { decision: to, reason, rule }; };
  // v0.26: a paused repository stops every agent action (also in observe mode), and per-tool limits.
  if (input.hook_event_name !== "PostToolUse") {
    const pd = pauseDecision(readJson(pauseFile(root)));
    if (pd.decision !== "none") { tighten(pd.decision as "deny" | "ask", pd.reason, "pause"); flags.push("paused"); }
    if (rules.limits?.length && d.decision !== "deny") {
      const ld = limitDecision(input.tool_name, recentActions(rules.receipts ? logTail(receiptFileFor(root, rules.receipts, input.session_id)) : [], input.session_id ? sanitizeText(String(input.session_id), 80) : undefined), rules.limits);
      if (ld.decision !== "none") { tighten(ld.decision as "deny" | "ask", ld.reason, ld.rule ?? "limits"); flags.push("over-limit"); }
    }
  }
  if (input.hook_event_name !== "PostToolUse" && rules.models.approved.length && rules.models.unapproved !== "off") {
    const md = modelDecision(model, rules, validApprovals(readJson(modelApprovalsFile(root))).valid);
    if (md.decision === "deny" || md.decision === "ask") tighten(md.decision, md.reason, md.rule ?? "models.approved");
    else if (md.approvedBy) flags.push("model-approved");
    if (!model) flags.push("model-unknown");
  }
  if (input.hook_event_name !== "PostToolUse" && input.tool_name === "Bash" && typeof input.tool_input.command === "string" && rules.packages.osv && rules.packages.vulnerable !== "off" && d.decision !== "deny") {
    const refs = packageInstalls(input.tool_input.command).filter((r) => !rules.packages.allow.includes(r.name));
    if (refs.some((r) => r.version)) {
      const hits = await osvCheck(refs, { timeoutMs: 2500 });
      if (hits === undefined) flags.push("osv-unavailable");
      else if (hits.length) tighten(rules.packages.vulnerable as "deny" | "ask", `known vulnerabilities in ${hits.map((h) => `${sanitizeText(h.ref.name, 60)}@${sanitizeText(h.ref.version ?? "", 30)} (${h.ids.slice(0, 3).join(", ")})`).join("; ")}`, "packages.vulnerable");
    }
  }
  const detector = o.detector ?? process.env.SAKTUM_DETECTOR;
  if (detector && input.hook_event_name !== "PostToolUse" && d.decision !== "deny") {
    const r = spawnSync(detector, { shell: true, input: JSON.stringify({ tool: input.tool_name, input: input.tool_input }), encoding: "utf8", timeout: 3000, maxBuffer: 1_000_000 });
    let j: { flag?: string; reason?: string; decision?: string } = {};
    try { j = JSON.parse((r.stdout ?? "").trim() || "{}"); } catch { /* not JSON */ }
    if (r.status !== 0 && !j.flag) flags.push("detector-unavailable");
    else if (j.flag) { const flag = sanitizeText(String(j.flag), 40).replace(/[^A-Za-z0-9_-]/g, "-"); flags.push(`detector:${flag}`);
      tighten(j.decision === "deny" ? "deny" : "ask", `a detector flagged this action (${flag}${j.reason ? `: ${sanitizeText(String(j.reason), 120)}` : ""})`, "detector"); }
  }
  return { root, rules, d, flags, ...(model ? { model } : {}) };
}

/** v0.23: Claude Code's Stop event: sign the session's model and token use as a Usage receipt (only when it changed). */
export async function writeUsageReceipt(input: HookInput & { transcript_path?: string }, o: HookOptions, service: string): Promise<void> {
  if (process.env.SAKTUM_HOOK_TEST === "1" || !input.transcript_path) return;
  let loaded: { root: string; rules: RepoRules } | undefined; try { loaded = loadRules(input.cwd ?? process.cwd(), o); } catch { return; }
  if (!loaded?.rules.receipts) return;
  let text = ""; try { if (statSync(input.transcript_path).size > 200_000_000) return; text = readFileSync(input.transcript_path, "utf8"); } catch { return; }
  const u = transcriptUsage(text); if (!u.messages) return;
  const file = receiptFileFor(loaded.root, loaded.rules.receipts, input.session_id);
  try {
    const prev = existsSync(file) ? parseReceiptLog(readFileSync(file, "utf8")).filter((e) => e.receipt.envelope.operation === "Usage").pop() : undefined;
    if (prev && JSON.stringify((prev.receipt.envelope.context as Record<string, unknown> | undefined)?.usage) === JSON.stringify(u.byModel)) return;
    const key = loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined); const { randomUUID } = await import("node:crypto");
    const total = Object.values(u.byModel).reduce((a, x) => a + x.input + x.output + x.cacheRead + x.cacheWrite, 0);
    appendReceiptLocked(file, (p) => chainEntry(p, signReceipt({ receiptFormat: "0.1",
      envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "agent-tool", operation: "Usage", tool: "session", caller: { agent: key.kid }, target: { service },
        argumentsHash: argumentsHash(u.byModel), timestamp: new Date().toISOString(), context: { usage: u.byModel, models: u.models, ...(input.session_id ? { session: sanitizeText(String(input.session_id), 80) } : {}) } },
      outcome: "allow", reason: `session usage: ${total} tokens across ${u.messages} model response(s) (${u.models.join(", ")})`, issuedAt: new Date().toISOString() }, key),
      { status: "ok", flags: ["usage"] }));
  } catch (e) { process.stderr.write(`Saktum: usage receipt not written (${sanitizeText((e as Error).message, 160)}).\n`); }
}

/** Sign and chain one receipt for a hook decision (or for an action that ran). */
export async function writeHookReceipt(x: Decided, input: HookInput, service: string): Promise<void> {
  const r = x.rules; if (!r?.receipts || process.env.SAKTUM_HOOK_TEST === "1") return;
  const post = input.hook_event_name === "PostToolUse";
  const d = post ? { decision: "none" as const, reason: "ran" } : x.d;
  try {
    const key = loadOrCreateKey(process.env.SAKTUM_HOOK_KEY || undefined);
    const flags = [...(d.decision === "ask" ? ["approval-requested"] : []), ...(r.mode === "observe" && d.decision !== "none" ? [`would-${d.decision}`] : []), ...(post ? [] : x.flags)];
    const blocked = d.decision === "deny" && r.mode === "enforce";
    const { randomUUID } = await import("node:crypto");
    appendReceiptLocked(receiptFileFor(x.root, r.receipts, input.session_id), (prev) => chainEntry(prev, signReceipt({ receiptFormat: "0.1",
      envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "agent-tool", operation: post ? "PostToolUse" : "PreToolUse", tool: sanitizeText(input.tool_name, 120), caller: { agent: key.kid }, target: { service },
        argumentsHash: argumentsHash(input.tool_input), timestamp: new Date().toISOString(), context: { rules: r.mode, ...(x.model && !post ? { model: x.model } : {}), ...(input.session_id ? { session: sanitizeText(String(input.session_id), 80) } : {}), ...("rule" in d && d.rule ? { rule: d.rule } : {}), ...(input.tool_use_id ? { toolUse: sanitizeText(String(input.tool_use_id), 80) } : {}), ...(input.session_id ? { session: sanitizeText(String(input.session_id), 80) } : {}) } },
      outcome: blocked ? "deny" : "allow", reason: post ? "the action ran" : d.decision === "none" ? "within the repository rules" : d.decision === "ask" ? `sent to a person: ${d.reason}` : d.reason, issuedAt: new Date().toISOString() }, key),
      { status: blocked ? "blocked" : "ok", ...(post ? { flags: ["ran"] } : flags.length ? { flags } : {}), ...("rule" in d && d.rule ? { code: d.rule.split(":")[0] } : {}), bom: { checks: ["repository-rules", ...(r.secrets !== "off" ? ["secrets"] : []), ...(r.packages.lookalike !== "off" ? ["packages"] : [])], decidedBy: `saktum ${ENGINE_VERSION} hook ${service}` } }));
  } catch (e) { process.stderr.write(`Saktum: receipt not written (${sanitizeText((e as Error).message, 160)}).\n`); }
}

/** The Claude Code hook (PreToolUse decides; PostToolUse records that it ran). */
export async function runClaudeCodeHook(o: HookOptions): Promise<void> {
  let input: HookInput;
  try { input = JSON.parse(await readStdin()) as HookInput; if (!input) return;
    if (input.hook_event_name === "Stop" || input.hook_event_name === "SessionEnd") { await writeUsageReceipt(input, o, "claude-code"); return; }
    if (typeof input.tool_name !== "string") return; } catch { return; }
  const x = await decideHook(input, { service: "claude-code", ...o });
  if (!x) return;
  if (!x.rules) { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: `Saktum: ${x.d.reason}.` } }) + "\n"); return; }
  await writeHookReceipt(x, input, "claude-code");
  const out = input.hook_event_name === "PostToolUse" ? undefined : claudeCodeHookOutput(x.d, x.flags.includes("paused") ? "enforce" : x.rules.mode);
  if (out) process.stdout.write(out + "\n");
}

/* ------------------------------------------------------------------ skills (for exposure) ------------------------- */

/** Cursor hook (beta): one event on stdin, Cursor's permission JSON on stdout. */
export async function runCursorHook(o: HookOptions): Promise<void> {
      let e: Record<string, unknown>;
      try { e = JSON.parse(await readStdin()) as Record<string, unknown>; } catch { process.stdout.write('{"permission":"allow"}\n'); return; }
      const input = cursorHookInput(e);
      const event = String(e.hook_event_name ?? "");
      if (!input) { process.stdout.write(event.startsWith("after") ? "{}\n" : '{"permission":"allow"}\n'); return; }
      const x = await decideHook(input, { service: "cursor", ...o });
      if (!x) { process.stdout.write(event === "afterFileEdit" ? "{}\n" : '{"permission":"allow"}\n'); return; }
      if (!x.rules) { process.stdout.write(JSON.stringify({ permission: "ask", userMessage: `Saktum: ${x.d.reason}.` }) + "\n"); return; }
      await writeHookReceipt(x, input, "cursor");
      process.stdout.write(cursorHookOutput(x.d, x.flags.includes("paused") ? "enforce" : x.rules.mode, event) + "\n");
}

/** Generic hook for any agent: JSON in, a decision out; returns the exit code (2 when denied). */
export async function runGenericHook(o: HookOptions & { agent: string }): Promise<number> {
      let j: Record<string, unknown>;
      try { j = JSON.parse(await readStdin()) as Record<string, unknown>; } catch { process.stdout.write('{"decision":"ask","reason":"Saktum: the hook input was not JSON"}\n'); return 0; }
      const input = genericHookInput(j);
      if (!input) { process.stdout.write('{"decision":"allow","reason":"nothing to decide"}\n'); return 0; }
      const x = await decideHook(input, { service: sanitizeText(o.agent, 40), ...o });
      if (!x) { process.stdout.write('{"decision":"allow","reason":"no rules here"}\n'); return 0; }
      if (x.rules) await writeHookReceipt(x, input, sanitizeText(o.agent, 40));
      const enforce = x.rules?.mode !== "observe" || x.flags.includes("paused");
      const decision = !enforce || x.d.decision === "none" ? "allow" : x.d.decision;
      process.stdout.write(JSON.stringify({ decision, reason: `Saktum: ${x.d.reason}${x.d.rule ? ` (${x.d.rule})` : ""}`, ...(x.flags.length ? { flags: x.flags } : {}) }) + "\n");
      return decision === "deny" ? 2 : 0;
}
