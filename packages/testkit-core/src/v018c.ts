// v0.18 (continued): protocol facets (SQL, Kubernetes), a documented Cedar subset, memory snapshots, imported evidence.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { canonicalize, sha256Tag, signDocument, verifyDocument, type SigningKey } from "@saktum/sign";

/** Wire-protocol facets: recognise destructive SQL and Kubernetes operations inside tool arguments. */
export interface Facets { kind: "sql" | "k8s"; verb: string; target: string; destructive: boolean; why: string }
const SQL_DESTRUCTIVE = new Set(["DROP", "TRUNCATE", "DELETE", "ALTER", "GRANT", "REVOKE", "UPDATE", "CREATE USER"]);
export function protocolFacets(args: Record<string, unknown>): Facets | undefined {
  const q = [args.query, args.sql, args.statement].find((v) => typeof v === "string") as string | undefined;
  if (q) {
    const s = q.replace(/\/\*[\s\S]*?\*\/|--.*$/gm, " ").trim().toUpperCase();
    const verb = s.startsWith("CREATE USER") ? "CREATE USER" : (s.match(/^[A-Z]+/)?.[0] ?? "UNKNOWN");
    const target = s.match(/\b(?:TABLE|FROM|INTO|UPDATE)\s+([A-Z0-9_."]+)/)?.[1]?.replace(/"/g, "") ?? "";
    const unboundedUpdate = verb === "UPDATE" && !/\bWHERE\b/.test(s), del = verb === "DELETE" && !/\bWHERE\b/.test(s);
    const destructive = ["DROP", "TRUNCATE", "ALTER", "GRANT", "REVOKE", "CREATE USER"].includes(verb) || unboundedUpdate || del || (verb === "UNKNOWN");
    return { kind: "sql", verb, target, destructive, why: destructive ? `SQL ${verb}${target ? ` on ${target}` : ""}${unboundedUpdate || del ? " without WHERE" : ""}` : `SQL ${verb}` };
  }
  const method = String(args.method ?? args.http_method ?? "").toUpperCase(), path = String(args.path ?? args.api_path ?? "");
  if (method && /^\/apis?\//.test(path)) {
    const m = path.match(/\/namespaces\/([^/]+)\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/);
    const ns = m?.[1] ?? "", resource = m?.[2] ?? path.split("/").filter(Boolean).pop() ?? "", name = m?.[3] ?? "", sub = m?.[4] ?? "";
    const verb = method === "GET" ? (name ? "get" : "list") : method === "DELETE" ? (name ? "delete" : "deletecollection") : method === "POST" ? "create" : method === "PUT" ? "update" : method === "PATCH" ? "patch" : "unknown";
    const destructive = verb === "delete" || verb === "deletecollection" || sub === "exec" || (/^prod/i.test(ns) && verb !== "get" && verb !== "list");
    return { kind: "k8s", verb, target: `${ns ? ns + "/" : ""}${resource}${name ? "/" + name : ""}${sub ? "/" + sub : ""}`, destructive, why: `Kubernetes ${verb} ${resource}${sub ? "/" + sub : ""}${ns ? ` in ${ns}` : ""}` };
  }
  return undefined;
}

/** A documented subset of the Cedar policy language, evaluated natively (no external engine):
 *  permit/forbid ( principal, action, resource with ==, action in [...] ) when { ... } unless { ... };
 *  conditions compare context attributes with == != < <= > >= and combine them with && and ||.
 *  Semantics follow Cedar: any matching forbid denies; otherwise at least one matching permit is required. */
interface CedarPolicy { effect: "permit" | "forbid"; principal?: string; action?: string[]; resource?: string; when: string[]; unless: string[]; text: string }
const ent = (s: string) => s.match(/"([^"]*)"/)?.[1] ?? s.trim();
export function parseCedar(text: string): CedarPolicy[] {
  // Supported (v0.19): permit/forbid; principal/action/resource with ==; action in [...]; when/unless with context
  // comparisons (== != < <= > >=), "in [...]" lists, "like" wildcards, .contains(), "has", joined by && and ||.
  const src = text.replace(/\/\/.*$/gm, "");
  const out: CedarPolicy[] = [];
  for (const m of src.matchAll(/(permit|forbid)\s*\(([\s\S]*?)\)\s*((?:(?:when|unless)\s*\{[\s\S]*?\}\s*)*);/g)) {
    const p: CedarPolicy = { effect: m[1] as "permit" | "forbid", when: [], unless: [], text: m[0].trim() };
    for (const part of m[2]!.split(/,(?![^[]*\])/)) { const t = part.trim();
      if (/^principal\s*==/.test(t)) p.principal = ent(t.split("==")[1]!);
      else if (/^resource\s*==/.test(t)) p.resource = ent(t.split("==")[1]!);
      else if (/^action\s*==/.test(t)) p.action = [ent(t.split("==")[1]!)];
      else if (/^action\s+in\s*\[/.test(t)) p.action = [...t.matchAll(/"([^"]*)"/g)].map((x) => x[1]!); }
    for (const c of m[3]!.matchAll(/(when|unless)\s*\{([\s\S]*?)\}/g)) (c[1] === "when" ? p.when : p.unless).push(c[2]!.trim());
    out.push(p);
  }
  if (src.trim() && out.length === 0) throw new Error("No Cedar policies could be read (Saktum supports a documented subset of Cedar).");
  return out;
}
function cedarCond(expr: string, ctx: Record<string, unknown>): boolean {
  return expr.split("||").some((or) => or.split("&&").every((term) => {
    const t = term.trim();
    const get = (path: string) => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], ctx);
    // v0.19: membership in a literal list, wildcard matching and containment.
    const inList = t.match(/^context\.([\w.]+)\s+in\s+\[(.*)\]$/); if (inList) { const v = get(inList[1]!); return [...inList[2]!.matchAll(/"([^"]*)"|(-?\d+(?:\.\d+)?)/g)].some((x) => (x[1] ?? Number(x[2])) === v); }
    const like = t.match(/^context\.([\w.]+)\s+like\s+"(.*)"$/); if (like) { const re = new RegExp("^" + like[2]!.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$"); return re.test(String(get(like[1]!) ?? "")); }
    const has = t.match(/^context\.([\w.]+)\.contains\((?:"([^"]*)"|(-?\d+(?:\.\d+)?))\)$/); if (has) { const v = get(has[1]!); const want = has[2] ?? Number(has[3]); return Array.isArray(v) ? v.includes(want) : typeof v === "string" && typeof want === "string" && v.includes(want); }
    const m = t.match(/^context\.([\w.]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/);
    if (!m) { const h = t.match(/^context\s+has\s+([\w.]+)$/); if (h) return h[1]!.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], ctx) !== undefined; return false; }
    const v = m[1]!.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], ctx);
    const lit = m[3]!.trim(); const want: unknown = /^".*"$/.test(lit) ? lit.slice(1, -1) : lit === "true" ? true : lit === "false" ? false : Number(lit);
    switch (m[2]) { case "==": return v === want; case "!=": return v !== want; case "<": return Number(v) < Number(want); case "<=": return Number(v) <= Number(want); case ">": return Number(v) > Number(want); default: return Number(v) >= Number(want); }
  }));
}
export function evaluateCedar(policies: CedarPolicy[], req: { principal: string; action: string; resource: string; context: Record<string, unknown> }) {
  const matches = (p: CedarPolicy) => (!p.principal || p.principal === req.principal) && (!p.action || p.action.includes(req.action)) && (!p.resource || p.resource === req.resource)
    && p.when.every((w) => cedarCond(w, req.context)) && !p.unless.some((u) => cedarCond(u, req.context));
  const forbid = policies.find((p) => p.effect === "forbid" && matches(p));
  if (forbid) return { allow: false, code: "cedar-forbid", reason: `forbidden by Cedar policy: ${forbid.text.slice(0, 120)}` };
  return policies.some((p) => p.effect === "permit" && matches(p)) ? { allow: true, code: "ok", reason: "permitted by Cedar policy" } : { allow: false, code: "cedar-no-permit", reason: "no Cedar policy permits this action (Cedar denies by default)" };
}

/** Memory governance: a signed snapshot of an agent's memory (files or a key-value JSON) and drift detection. */
function memoryMap(path: string): Record<string, string> {
  const st = statSync(path);
  if (st.isFile()) { try { const j = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>; return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, sha256Tag(canonicalize(v))])); } catch { return { [path]: sha256Tag(readFileSync(path)) }; } }
  const out: Record<string, string> = {};
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p); if (s.isDirectory()) walk(p); else out[relative(path, p)] = sha256Tag(readFileSync(p)); } };
  walk(path); return out;
}
export function memorySnapshot(path: string, key: SigningKey, o: { ttlSeconds?: number; policy?: "deny-on-drift" | "alert-on-drift" } = {}) {
  const items = memoryMap(path);
  return signDocument({ memorySnapshotFormat: "0.1", snapshotHash: sha256Tag(canonicalize(items)), items, policy: o.policy ?? "deny-on-drift",
    expires: new Date(Date.now() + (o.ttlSeconds ?? 7 * 86400) * 1000).toISOString(), at: new Date().toISOString() }, key);
}
export function memoryDrift(path: string, snapshot: { snapshotHash: string; items: Record<string, string>; expires: string }) {
  const v = verifyDocument(snapshot as never); const now = memoryMap(path);
  const changed = Object.keys({ ...now, ...snapshot.items }).filter((k) => now[k] !== snapshot.items[k]);
  return { valid: v.valid, expired: snapshot.expires < new Date().toISOString(), drift: changed.length > 0, changed: changed.slice(0, 20) };
}

/** Imported evidence: decisions recorded by another system (Microsoft AGT audit logs, OpenTelemetry spans), re-signed
 *  by Saktum as "imported": Saktum attests it received these records unchanged, not that it made the decisions. */
export interface ImportedDecision { tool: string; outcome: "allow" | "deny" | "error"; reason: string; agent?: string; at: string; source: string; originalDigest: string }
export function importDecisions(text: string, format: "agt" | "otel"): ImportedDecision[] {
  if (format === "agt") return text.split("\n").filter((l) => l.trim()).map((l) => { const j = JSON.parse(l) as Record<string, unknown>;
    const allowed = j.allowed ?? (typeof j.decision === "string" ? /allow|permit/i.test(j.decision) : undefined);
    return { tool: String(j.action ?? j.tool ?? j.tool_name ?? "unknown"), outcome: allowed === undefined ? "error" : allowed ? "allow" : "deny",
      reason: String(j.reason ?? j.matched_rule ?? j.rule ?? ""), agent: j.agent_id ? String(j.agent_id) : j.agent_did ? String(j.agent_did) : undefined,
      at: String(j.timestamp ?? j.time ?? new Date().toISOString()), source: "agt-audit", originalDigest: sha256Tag(l) }; });
  const j = JSON.parse(text) as { resourceSpans?: { scopeSpans?: { spans?: { name?: string; startTimeUnixNano?: string; attributes?: { key: string; value: Record<string, unknown> }[] }[] }[] }[] };
  const out: ImportedDecision[] = [];
  for (const rs of j.resourceSpans ?? []) for (const ss of rs.scopeSpans ?? []) for (const sp of ss.spans ?? []) {
    const attr = Object.fromEntries((sp.attributes ?? []).map((a) => [a.key, Object.values(a.value)[0]]));
    const dec = String(attr["governance.decision"] ?? attr["saktum.outcome"] ?? attr["decision"] ?? "");
    out.push({ tool: String(attr["gen_ai.tool.name"] ?? attr["tool"] ?? sp.name ?? "unknown"), outcome: /allow|permit/i.test(dec) ? "allow" : /deny|block/i.test(dec) ? "deny" : "error",
      reason: String(attr["governance.reason"] ?? attr["saktum.reason"] ?? ""), agent: attr["agent.id"] ? String(attr["agent.id"]) : undefined,
      at: sp.startTimeUnixNano ? new Date(Number(BigInt(sp.startTimeUnixNano) / 1_000_000n)).toISOString() : new Date().toISOString(), source: "otel", originalDigest: sha256Tag(canonicalize(sp)) });
  }
  return out;
}
