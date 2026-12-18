// Limits and pause (v0.26). Per-tool limits cap how often a tool may run in one agent session or one minute (AIUC-1
// D003.2), counted from the session's own receipt log, so there is no extra state to keep. A pause (saktum pilot pause)
// makes every action in a repository wait for a person, or be refused, until it is resumed: a one-command stop that
// also applies in observe mode. Pure functions; the hook reads the files.
import type { HookDecision } from "./rules.js";
import { textMatch } from "./rules.js";
import type { ReceiptLogEntry } from "./receipts.js";
import { sanitizeText } from "./safe.js";

export interface ToolLimit { tool: string; perSession?: number; perMinute?: number; over: "ask" | "deny" }
export interface PauseState { pause: "0.1"; mode: "ask" | "deny"; at: string; by: string; reason?: string }

/** The limits: list of a rules file. Each item names a tool (or a pattern) and at least one of per_session, per_minute. */
export function parseLimits(v: unknown): ToolLimit[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error("limits must be a list, for example: - { tool: Bash, per_minute: 30 }");
  return v.map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>; const where = `limits[${i}]`;
    if (typeof o.tool !== "string" || !o.tool.trim()) throw new Error(`${where}.tool must name a tool, for example Bash or mcp__*`);
    const n = (k: string) => { const y = o[k]; if (y === undefined || y === null) return undefined; if (typeof y !== "number" || !Number.isInteger(y) || y < 1) throw new Error(`${where}.${k} must be a whole number of 1 or more`); return y; };
    const perSession = n("per_session"), perMinute = n("per_minute");
    if (perSession === undefined && perMinute === undefined) throw new Error(`${where} needs per_session, per_minute or both`);
    const over = (o.over ?? "ask") as string; if (over !== "ask" && over !== "deny") throw new Error(`${where}.over must be ask or deny`);
    return { tool: o.tool.trim(), ...(perSession ? { perSession } : {}), ...(perMinute ? { perMinute } : {}), over };
  });
}

/** Earlier actions of this session that ran or were allowed to (denied ones do not count), from its receipt log. */
export function recentActions(entries: ReceiptLogEntry[], session?: string): { tool: string; at: number }[] {
  return entries.filter((e) => {
    const env = e.receipt?.envelope; if (!env || env.operation !== "PreToolUse") return false;
    if (e.receipt.outcome === "deny" || e.result?.status === "blocked") return false;
    const s = (env.context as { session?: string } | undefined)?.session; return !session || !s || s === session;
  }).map((e) => ({ tool: e.receipt.envelope.tool, at: Date.parse(e.receipt.envelope.timestamp) })).filter((a) => Number.isFinite(a.at));
}

/** Whether this action goes over a limit. The first limit that matches the tool and is reached decides. */
export function limitDecision(tool: string, recent: { tool: string; at: number }[], limits: ToolLimit[], now = Date.now()): HookDecision {
  for (const l of limits) {
    if (!textMatch(l.tool, tool)) continue;
    const same = recent.filter((a) => textMatch(l.tool, a.tool));
    if (l.perSession !== undefined && same.length >= l.perSession)
      return { decision: l.over, reason: `the limit of ${l.perSession} ${sanitizeText(l.tool, 60)} action(s) per agent session is reached`, rule: "limits.per_session" };
    if (l.perMinute !== undefined) { const minute = same.filter((a) => now - a.at < 60_000).length;
      if (minute >= l.perMinute) return { decision: l.over, reason: `the limit of ${l.perMinute} ${sanitizeText(l.tool, 60)} action(s) per minute is reached`, rule: "limits.per_minute" }; }
  }
  return { decision: "none", reason: "" };
}

/** A paused repository: every action waits for a person (or is refused), whatever else the rules say. */
export function pauseDecision(p: unknown): HookDecision {
  const s = p as Partial<PauseState> | undefined;
  if (!s || s.pause !== "0.1" || (s.mode !== "ask" && s.mode !== "deny")) return { decision: "none", reason: "" };
  const why = s.reason ? `: ${sanitizeText(String(s.reason), 140)}` : "";
  return { decision: s.mode, reason: `agents in this repository are paused by ${sanitizeText(String(s.by ?? "someone"), 60)} since ${sanitizeText(String(s.at ?? ""), 30)}${why}. Resume with: saktum pilot resume`, rule: "pause" };
}
