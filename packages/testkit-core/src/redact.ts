// Redaction of commands and addresses for anything shown or shared (v0.24: a leaf module, used by exposure and fleet).
import { sanitizeText } from "./safe.js";
const SECRET_FLAG = /(key|token|secret|password|passwd|auth|bearer|credential|cookie)/i;
const RANDOM = /^[A-Za-z0-9_\-+/=]{24,}$/;
/** Redact secrets in a command line: values of secret-looking flags, long random strings, URL credentials and queries. */
export function redactCommand(command: string | undefined, args: string[] = []): string {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const eq = a.indexOf("=");
    if (a.startsWith("-") && eq > 0 && SECRET_FLAG.test(a.slice(0, eq))) { out.push(`${a.slice(0, eq)}=\u2039redacted\u203a`); continue; }
    if (a.startsWith("-") && SECRET_FLAG.test(a) && i + 1 < args.length && !args[i + 1]!.startsWith("-")) { out.push(a, "\u2039redacted\u203a"); i++; continue; }
    if (RANDOM.test(a) && !/^[a-z@][a-z0-9@/._-]*$/.test(a)) { out.push("\u2039redacted\u203a"); continue; }
    out.push(redactUrl(a));
  }
  return sanitizeText([command ?? "", ...out].join(" ").trim(), 300);
}
export function redactUrl(s: string): string {
  if (!/^https?:\/\//i.test(s)) return s;
  try { const u = new URL(s); u.username = ""; u.password = ""; u.search = ""; u.hash = ""; return u.toString(); } catch { return s; }
}

