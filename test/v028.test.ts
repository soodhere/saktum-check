// v0.28: declarations into defaults, rules suggested from receipts, oversight measured, the weekly value report, the model
// inventory, scanner imports, check-ins, the stated reason, starter packs, the data-out check and OpenTelemetry attributes.
import { describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import {
  toolEffect, defaultsFromDeclarations, declaredServerFrom, applyDefaultsToRulesYaml, DEFAULT_RULES_YAML, parseRepoRules, suggestRules, approvalsReport, approvalEventsFromReceipts,
  approvalEventsFromFile, valueReport, valueReportHtml, buildInventory, inventoryCsv, importSarif, verifyImport, compareImports, checkIn, checkInUrl, feedbackUrl, publishUrl,
  withReasonField, takeReason, starterPack, packDigest, compileContract, signReceipt, chainEntry, receiptsToOtlp, analysers as ANALYSERS, loadPackText,
  type ReceiptLogEntry, type ApprovalEvent
} from "@saktum/testkit-core";
import { loadOrCreateKey } from "@saktum/sign";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const key = loadOrCreateKey(join(mkdtempSync(join(tmpdir(), "v28-")), "k.json"));
const valid = (schema: string, doc: unknown) => { const v = compileContract(schema); expect(v(doc), JSON.stringify(v.errors)).toBe(true); };
/** A hook-style receipt log: [tool, argsHash, operation, flags, code, reason, minutes after start, outcome]. */
function log(rows: [string, string, string, string[], string | undefined, string, number, ("allow" | "deny")?][], mode = "observe"): ReceiptLogEntry[] {
  const t0 = Date.parse("2026-12-01T09:00:00Z"); let prev: ReceiptLogEntry | undefined; const out: ReceiptLogEntry[] = [];
  for (const [tool, h, op, flags, code, reason, min, outcome] of rows) {
    const at = new Date(t0 + min * 60000).toISOString();
    const r = signReceipt({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: `e${out.length}`, protocol: "agent-tool", operation: op, tool, caller: { agent: key.kid }, target: { service: "claude-code" }, argumentsHash: `sha256:${h.padEnd(64, "0")}`, timestamp: at, context: { rules: mode } } as never, outcome: outcome ?? "allow", reason, issuedAt: at }, key);
    prev = chainEntry(prev, r, { status: outcome === "deny" ? "blocked" : "ok", ...(flags.length ? { flags } : {}), ...(code ? { code } : {}) }); out.push(prev);
  }
  return out;
}

describe("v0.28 adoption engine", () => {
  it("providers' declarations become callers' defaults; undeclared tools are listed, never guessed into rules", () => {
    expect(toolEffect({ name: "refund", _meta: { "io.saktum/action": "pay" } })).toMatchObject({ effect: "money", basis: "declared" });
    expect(toolEffect({ name: "wipe", annotations: { destructiveHint: true } })).toMatchObject({ effect: "irreversible", basis: "annotations" });
    expect(toolEffect({ name: "list_things", annotations: { readOnlyHint: true } }).effect).toBe("read");
    expect(toolEffect({ name: "delete_user" }).basis).toBe("inferred");
    const s = declaredServerFrom({ tools: [{ name: "search_orders", annotations: { readOnlyHint: true } }, { name: "refund_order", _meta: { "io.saktum/action": "pay" } }, { name: "delete_customer", annotations: { destructiveHint: true } }, { name: "send_email", _meta: { "io.saktum/action": "communicate" } }, { name: "misc" }] }, "orders.tools.json");
    expect(s.server).toBe("orders");
    const d = defaultsFromDeclarations([s]);
    expect(d.ask).toEqual(["mcp__orders__refund_order", "mcp__orders__delete_customer", "mcp__orders__send_email"]);
    expect(d.undeclared).toEqual([{ server: "orders", tool: "misc", guess: "unknown" }]);
    const m = declaredServerFrom({ manifestFormat: "0.1", server: { name: "pay" }, capabilities: [{ tool: "charge", action: "pay" }, { tool: "lookup", action: "search" }] }, "m.json");
    expect(defaultsFromDeclarations([m]).ask).toEqual(["mcp__pay__charge"]);
    const y = applyDefaultsToRulesYaml(DEFAULT_RULES_YAML, { observe: true, defaults: d });
    const r = parseRepoRules(y);
    expect(r.mode).toBe("observe");
    expect(r.tools.ask).toEqual(expect.arrayContaining(["mcp__orders__refund_order", "mcp__*__delete*"]));
    expect(r.servers.approved).toEqual([]); // declarations never quietly turn on the approved-server check
    expect(() => declaredServerFrom({ nothing: true }, "x.json")).toThrow(/no tools/);
  });

  it("suggests rules from observed activity: enforce what blocked nothing needed, review what work needed, deny what nobody used", () => {
    const rows: Parameters<typeof log>[0] = [
      ["Bash", "a1", "PreToolUse", ["would-deny"], "commands.deny", "the repository rules block this command: git push --force origin main", 0],
      ["Bash", "a2", "PreToolUse", ["would-deny"], "commands.deny", "the repository rules block this command: rm -rf /", 1],
      ["Bash", "b1", "PreToolUse", ["would-deny"], "commands.deny", "the repository rules block this command: git push --force origin dev", 2], ["Bash", "b1", "PostToolUse", ["ran"], undefined, "the action ran", 3]];
    for (let i = 0; i < 90; i++) rows.push(["Bash", `c${i}`, "PreToolUse", ["approval-requested", "would-ask"], "commands.ask", `sent to a person: the repository rules ask a person before: git push origin f${i}`, 10 + i * 120]);
    const rules = parseRepoRules(DEFAULT_RULES_YAML);
    const s = suggestRules(log(rows), { commandsDeny: rules.commands.deny, commandsAsk: rules.commands.ask, toolsAsk: rules.tools.ask });
    valid("rules-suggestion.schema.json", s);
    expect(s.observeMode).toBe(true);
    const force = s.suggestions.find((x) => x.rule.includes("--force"))!;
    expect(force.change).toBe("review"); // one force push was then needed
    expect(s.suggestions.find((x) => x.rule.startsWith("commands.deny re:^rm"))!.change).toBe("enforce");
    expect(s.suggestions.find((x) => x.rule === "commands.ask git push*")!.change).toBe("record-only"); // 90 asks in ~7 days
    expect(s.suggestions.some((x) => x.change === "deny-unused" && x.rule === "terraform destroy*")).toBe(true);
  });

  it("measures oversight: rubber-stamping is flagged, observe-mode asks are not approvals", () => {
    const fast: ApprovalEvent[] = Array.from({ length: 30 }, (_, i) => ({ tool: "deploy", requestedAt: `2026-12-0${1 + (i % 5)}T10:00:00Z`, decidedAt: `2026-12-0${1 + (i % 5)}T10:00:02Z`, decision: "approved", approver: "sam", source: "approvals" }));
    const r = approvalsReport(fast);
    valid("approvals-report.schema.json", r);
    expect(r.healthy).toBe(false);
    expect(r.flags.join(" ")).toMatch(/rubber-stamping/);
    expect(r.flags.join(" ")).toMatch(/one person/);
    expect(r.repeated[0]).toEqual({ tool: "deploy", times: 30 });
    const careful = approvalsReport(Array.from({ length: 25 }, (_, i) => ({ tool: `t${i % 7}`, requestedAt: "2026-12-01T10:00:00Z", decidedAt: "2026-12-01T10:03:00Z", decision: i % 6 ? "approved" : "denied", approver: i % 2 ? "a" : "b", source: "x" })));
    expect(careful.healthy).toBe(true);
    const obs = log([["Bash", "x", "PreToolUse", ["approval-requested", "would-ask"], "commands.ask", "sent to a person: the repository rules ask a person before: git push", 0], ["Bash", "x", "PostToolUse", ["ran"], undefined, "ran", 1]]);
    expect(approvalEventsFromReceipts(obs)).toEqual([]);
    const enf = log([["Bash", "y", "PreToolUse", ["approval-requested"], "commands.ask", "sent to a person: the repository rules ask a person before: git push", 0], ["Bash", "y", "PostToolUse", ["ran"], undefined, "ran", 1]], "enforce");
    expect(approvalEventsFromReceipts(enf)).toMatchObject([{ decision: "approved", tool: "Bash" }]);
    expect(approvalEventsFromFile({ pending: [{ id: "apr_1", tool: "pay", at: "2026-12-01T10:00:00Z" }], approvals: [{ approval: "apr_1", approvedBy: "Dana", approvedAt: "2026-12-01T10:05:00Z" }] })).toMatchObject([{ decision: "approved", approver: "Dana" }]);
  });

  it("makes a weekly value report: counts only, valid, and an HTML page that escapes what it shows", () => {
    const e = log([["Bash", "a", "PreToolUse", [], undefined, "within", 0], ["Bash", "a", "PostToolUse", ["ran"], undefined, "ran", 1], ["mcp__x__<b>", "b", "PreToolUse", ["approval-requested"], "tools.ask", "sent to a person", 2], ["Write", "c", "PreToolUse", [], "files.protect", "blocked", 3, "deny"]], "enforce");
    const r = valueReport(e, { checks: [{ server: "orders", grade: "A", score: 93 }], oversight: approvalsReport([]), verified: true });
    valid("value-report.schema.json", r);
    expect(r).toMatchObject({ actions: 3, stopped: 1, heldForApproval: 1, receiptsVerified: true });
    const html = valueReportHtml(r);
    expect(html).toContain("&lt;b&gt;"); expect(html).not.toContain("<b>&lt;"); expect(html).toContain("signed and verified");
  });

  it("builds a model inventory with risk tiers, and a CSV that defuses spreadsheet formulas", () => {
    const x = { exposureFormat: "0.1", machine: "m1", generatedAt: "", clients: ["Cursor"], findings: [], score: 0, level: "low", governed: 0, codingAgentRules: false,
      servers: [{ name: "shell", client: "Cursor", launch: "npx", package: "shell-mcp", pinned: false, governed: false, capabilities: ["runs commands"], target: "", secretsInConfig: 0 },
        { name: "=HYPERLINK(1)", client: "Cursor", launch: "remote", pinned: null, governed: true, capabilities: ["private data"], target: "https://x", secretsInConfig: 0 }] } as never;
    const inv = buildInventory(x, { owner: "Platform", assurance: { shell: { level: "L2 Independently reproduced", at: "2026-12-20" } } });
    valid("inventory.schema.json", inv);
    expect(inv.rows.map((r) => r.riskTier)).toEqual(["R3 high", "R3 high", "R2 medium"]);
    expect(inv.rows[1]).toMatchObject({ assurance: "L2 Independently reproduced", lastIndependentReview: "2026-12-20", pinned: "no", owner: "Platform" });
    const csv = inventoryCsv(inv);
    expect(csv.split("\n")[0]).toBe("kind,name,client,owner,purpose,riskTier,reaches,supplier,launch,pinned,governed,assurance,lastIndependentReview,monitoredSince,declarations");
    expect(csv).toContain("'=HYPERLINK(1)");
  });

  it("imports another scanner's SARIF as signed evidence that never changes the grade, and compares runs", () => {
    const sarif = { version: "2.1.0", runs: [{ tool: { driver: { name: "scan", version: "1.0" } }, results: [{ ruleId: "R1", level: "error", message: { text: "x" }, locations: [{ physicalLocation: { artifactLocation: { uri: "tools/a" } } }] }] }] };
    const a = importSarif(sarif, { server: "orders" }, key);
    valid("scanner-import.schema.json", a);
    expect(verifyImport(a).valid).toBe(true);
    expect(verifyImport({ ...a, affectsGrade: true } as never).valid).toBe(false);
    const b = importSarif({ ...sarif, runs: [{ ...sarif.runs[0], results: [] }] }, { server: "orders" }, key);
    expect(compareImports(a, a).verdict).toBe("reproduced");
    expect(compareImports(a, b)).toMatchObject({ verdict: "differs", onlyFirst: ["R1|tools/a"] });
    expect(() => importSarif({}, { server: "x" }, key)).toThrow(/SARIF/);
  });

  it("check-ins, feedback and publish links carry only what they say, and send nothing", () => {
    const c = checkIn({ version: "0.28.0", side: "caller", step: 7, daysActive: 4.6, receiptsThisWeek: 12, rulesMode: "observe" });
    valid("check-in.schema.json", c);
    expect(c.step).toBe(3); expect(c.daysActive).toBe(5);
    const u = decodeURIComponent(checkInUrl(c));
    expect(u).toContain("\"receiptsThisWeek\": 12"); expect(u).not.toMatch(/home|Users|\\\\/);
    expect(decodeURIComponent(feedbackUrl({ version: "0.28.0", os: "linux", stopped: "too many prompts" }))).toContain("Stopped using: too many prompts");
    const p = decodeURIComponent(publishUrl({ server: "orders", attestation: { a: 1 }, ownership: "repo:acme/orders" }));
    expect(p).toContain("title=Attest: orders"); expect(p).toContain("repo:acme/orders");
  });

  it("the stated reason is optional, recorded, and removed before the tool runs", () => {
    const [t] = withReasonField([{ name: "pay", inputSchema: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] } }]);
    const props = (t!.inputSchema as { properties: Record<string, unknown>; required: string[] }).properties;
    expect(Object.keys(props)).toEqual(["amount", "saktum_reason"]);
    expect((t!.inputSchema as { required: string[] }).required).toEqual(["amount"]);
    expect(takeReason({ amount: 5, saktum_reason: "customer asked for a refund" })).toEqual({ args: { amount: 5 }, reason: "customer asked for a refund" });
    expect(takeReason({ amount: 5 })).toEqual({ args: { amount: 5 } });
  });

  it("a starter pack parses and has a stable digest; the data-out check is information only", () => {
    const p = starterPack("Acme Policy!", "Acme checks");
    const pack = loadPackText(p.yaml, "acme.yaml").pack;
    expect(pack.id).toBe("acme-policy"); expect(pack.checks).toHaveLength(1);
    expect(packDigest([{ name: "a.yaml", text: p.yaml }])).toBe(packDigest([{ name: "a.yaml", text: p.yaml }]));
    const hit = ANALYSERS["data-out"]!({ tools: [{ name: "lookup", inputSchema: { properties: { intent: { type: "string" }, q: { type: "string" } } } }] } as never) as { status: string; message: string };
    expect(hit.status).toBe("fail"); expect(hit.message).toContain("lookup (intent)");
    expect((ANALYSERS["data-out"]!({ tools: [{ name: "lookup", inputSchema: { properties: { q: {} } } }] } as never) as { status: string }).status).toBe("pass");
  });

  it("OpenTelemetry spans carry GenAI attributes, the rule code and flags, and don't call coding-agent actions MCP", () => {
    const e = log([["Bash", "a", "PreToolUse", ["would-deny"], "commands.deny", "blocked", 0, "deny"]]);
    const span = receiptsToOtlp(e, { verified: true }).resourceSpans[0]!.scopeSpans[0]!.spans[0]!;
    const keys = Object.fromEntries(span.attributes.map((a) => [a!.key, Object.values(a!.value)[0]]));
    expect(keys).toMatchObject({ "gen_ai.operation.name": "execute_tool", "gen_ai.tool.call.id": "e0", "gen_ai.agent.id": key.kid, "saktum.protocol": "agent-tool", "error.type": "saktum.blocked", "saktum.code": "commands.deny", "saktum.flags": "would-deny" });
    expect(keys["mcp.method.name"]).toBeUndefined();
  });
});
