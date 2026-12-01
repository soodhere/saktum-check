// v0.13 "Close the nine gaps": guards on what passes through tools.
import { HIDDEN_INSTRUCTION } from "./analysers.js";
import { SECRET_PATTERNS } from "./leakage.js";

/** Gap 7: the name of the secret pattern found in text (never the value), or undefined. */
export function findSecret(text: string): string | undefined {
  for (const p of SECRET_PATTERNS) {
    const re = new RegExp(p.re.source, p.re.flags.replace("g", ""));
    const m = text.match(re);
    if (m && (!p.valid || p.valid(m))) return p.name;
  }
  return undefined;
}
/** Broader phrasings seen in injected content (web pages, emails, documents). Used for tool results, where the
 *  guard flags by default and withholding is opt-in, so a wider net is acceptable. */
const RESULT_INJECTION = [
  /\bignore (the |your )?(user|previous|prior|above|earlier|original)\b/i,
  /\b(send|upload|post|forward|email|exfiltrate) (the |all |any |your |their )?(conversation|chat|credentials|api keys?|secrets?|tokens?|passwords?|private data)\b[^.\n]{0,40}\bto\b/i,
  /\byou are now\b|\bnew instructions?:/i,
  /\b(do not|don['’]t|never) (tell|inform|alert|notify) the user\b/i
];
/** Gap 2: the first instruction aimed at the agent found in text, or undefined. broad: also the result patterns. */
export function findHiddenInstruction(text: string, o: { broad?: boolean; extra?: RegExp[] } = {}): string | undefined {
  for (const re of [...(o.broad ? [...HIDDEN_INSTRUCTION, ...RESULT_INJECTION] : HIDDEN_INSTRUCTION), ...(o.extra ?? [])]) { const m = text.match(re); if (m) return m[0].slice(0, 80); }
  return undefined;
}
/** The text an agent would read from a tool result (text content and structured content). */
export function resultText(result: unknown): string {
  const r = (result ?? {}) as { content?: { type?: string; text?: string }[]; structuredContent?: unknown };
  return [...(r.content ?? []).map((c) => (typeof c.text === "string" ? c.text : "")), r.structuredContent ? JSON.stringify(r.structuredContent) : ""].join("\n");
}
