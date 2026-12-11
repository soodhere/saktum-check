// v0.21: traction. Free entry points that spread on their own:
//  1. exposure: a passive assessment of every agent client on a machine (reads configuration only, starts nothing),
//     merged across machines into one organisation report.
//  2. repository rules: .saktum/agents.yml, enforced on coding agents before each tool call (Claude Code PreToolUse hook).
//     Rules only tighten: they block or ask, never grant more than the agent's own settings.
//  3. work receipts for pull requests: a verified summary of what an agent did, from its receipt logs.
//  4. maintainer requests: a polite issue text with exact fixes (Saktum never posts anything itself).
//  5. GRC rows: evidence mapped to controls, as CSV for audit tools.
// Pure functions here; the CLI handles files, keys and output. Secrets are counted, never output.
import { parse as parseYaml } from "yaml";
import type { ToolDef } from "@saktum/transports";
import { sanitizeText } from "./safe.js";
import { findSecret } from "./guards.js";
import { lookalikeOf } from "./v018.js";
import { redactCommand, redactUrl } from "./fleet.js";
import { contextCost } from "./analysers.js";
import { draftTools } from "./draft.js";
import { verifyReceiptsWithTrust } from "./v018.js";
import type { ReceiptLogEntry } from "./receipts.js";
import type { ConfiguredServer } from "./scanconfig.js";
import type { Framework } from "./crosswalk.js";
import { packageInstalls, packageLookalike } from "./packages-check.js";

export * from "./exposure.js";
export * from "./rules.js";
import { type RepoRules, type HookDecision } from "./rules.js";

/* ---------------------------------------------------------- 3. work receipts for pull requests --------------------- */

export interface WorkSummary {
  logs: { name: string; outcome: string; calls: number; errors: string[] }[]; calls: number; blocked: number; asked: number; askedThenRan?: number;
  tools: { tool: string; count: number }[]; blockedActions: { tool: string; reason: string }[]; signers: string[]; from?: string; to?: string;
}
/** What an agent did, from its receipt logs, with each log verified (signatures and hash chain). */
export function workSummary(logs: { name: string; entries: ReceiptLogEntry[] }[], trust?: { keys: string[] }): WorkSummary {
  const every = logs.flatMap((l) => l.entries);
  // Decisions are PreToolUse (and MCP/A2A) receipts; PostToolUse receipts only confirm that an action ran.
  const ran = new Set(every.filter((e) => e.receipt.envelope.operation === "PostToolUse").map((e) => String((e.receipt.envelope.context as Record<string, unknown> | undefined)?.toolUse ?? "")).filter(Boolean));
  const all = every.filter((e) => e.receipt.envelope.operation !== "PostToolUse" && e.receipt.envelope.operation !== "Usage");
  const askedList = all.filter((e) => (e.result.flags ?? []).includes("approval-requested"));
  const byTool = new Map<string, number>();
  for (const e of all) byTool.set(e.receipt.envelope.tool, (byTool.get(e.receipt.envelope.tool) ?? 0) + 1);
  const times = all.map((e) => e.receipt.issuedAt).sort();
  const verified = logs.map((l) => { const v = verifyReceiptsWithTrust(l.entries, trust as never); return { name: l.name, outcome: v.outcome, calls: l.entries.filter((e) => e.receipt.envelope.operation !== "PostToolUse" && e.receipt.envelope.operation !== "Usage").length, errors: v.errors.slice(0, 5), signers: v.signers }; });
  return {
    logs: verified.map(({ signers: _s, ...x }) => x), calls: all.length,
    blocked: all.filter((e) => e.receipt.outcome === "deny").length,
    asked: askedList.length, ...(ran.size ? { askedThenRan: askedList.filter((e) => ran.has(String((e.receipt.envelope.context as Record<string, unknown> | undefined)?.toolUse ?? ""))).length } : {}),
    tools: [...byTool].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tool, count]) => ({ tool: sanitizeText(tool, 60), count })),
    blockedActions: all.filter((e) => e.receipt.outcome === "deny").slice(0, 10).map((e) => ({ tool: sanitizeText(e.receipt.envelope.tool, 60), reason: sanitizeText(e.receipt.reason ?? "", 160) })),
    signers: [...new Set(verified.flatMap((v) => v.signers))], ...(times.length ? { from: times[0], to: times[times.length - 1] } : {})
  };
}
const MARK: Record<string, string> = { VERIFIED: "✅ verified", INCOMPLETE: "☑️ intact (signer not pinned)", UNVERIFIABLE: "⚠️ unverifiable", TAMPERED: "❌ tampered" };
/** Markdown for a pull request or a CI job summary. */
export function workSummaryMarkdown(s: WorkSummary): string {
  const md = (x: string) => x.replace(/[|`<>]/g, (c) => `\\${c}`);
  const lines = [`### Agent work receipt`, "",
    `${s.calls} agent action(s)${s.from ? ` between ${s.from.slice(0, 16).replace("T", " ")} and ${s.to!.slice(0, 16).replace("T", " ")} UTC` : ""}: **${s.blocked} blocked**, **${s.asked} sent to a person**${s.askedThenRan !== undefined ? ` (${s.askedThenRan} approved and ran)` : ""}, the rest within the repository rules.`, "",
    `| Log | Actions | Integrity |`, `| --- | --- | --- |`, ...s.logs.map((l) => `| ${md(l.name)} | ${l.calls} | ${MARK[l.outcome] ?? l.outcome} |`), ""];
  if (s.tools.length) lines.push(`Most used: ${s.tools.map((t) => `${md(t.tool)} ×${t.count}`).join(", ")}.`, "");
  if (s.blockedActions.length) lines.push(`Blocked:`, ...s.blockedActions.map((b) => `- ${md(b.tool)}: ${md(b.reason)}`), "");
  if (s.signers.length) lines.push(`Signed by ${s.signers.map((k) => `\`${k.slice(0, 24)}…\``).join(", ")}. Verify yourself: \`npx saktum receipts verify <log>\`.`, "");
  if (s.logs.some((l) => l.outcome === "TAMPERED")) lines.push(`> **A log does not verify:** ${md(s.logs.filter((l) => l.outcome === "TAMPERED").flatMap((l) => l.errors).slice(0, 3).join("; "))}`, "");
  lines.push(`<sub>Self-signed by the developer's key: proves the record was not changed, not who ran the agent. Generated by [Saktum](https://saktum.vercel.app/repos) (open source).</sub>`);
  return lines.join("\n") + "\n";
}

/* ---------------------------------------------------------- 4. maintainer requests --------------------------------- */

/** A polite issue for a server's maintainers: what would let agents use it safely, with the exact change. Never posted
 *  by Saktum; the person reads it and decides. Positive framing; counts, not judgements. */
export function maintainerRequest(server: string, tools: ToolDef[], fixCode: string): { title: string; body: string; worthAsking: boolean } {
  const noAnn = tools.filter((t) => { const a = (t.annotations ?? {}) as Record<string, unknown>; return a.readOnlyHint === undefined && a.destructiveHint === undefined; });
  const noDesc = tools.filter((t) => !(t.description ?? "").trim());
  const params = tools.flatMap((t) => Object.entries(((t.inputSchema as { properties?: Record<string, { description?: string }> } | undefined)?.properties) ?? {}).map(([k, v]) => ({ tool: t.name, k, v })));
  const noParamDesc = params.filter((p) => !(p.v?.description ?? "").trim());
  const cost = contextCost(tools).contextCostTokens;
  const drafts = draftTools(tools);
  const name = sanitizeText(server, 80);
  const asks: string[] = [];
  if (noAnn.length) asks.push(`**Tool annotations** for ${noAnn.length} of ${tools.length} tools (\`readOnlyHint\`, \`destructiveHint\`). Clients and governance tools use them to let agents read freely and ask before changes. Suggested values below, inferred from each tool's name and description: please correct any that are wrong.`);
  if (noDesc.length) asks.push(`**Descriptions** for ${noDesc.length} tool(s): ${noDesc.slice(0, 8).map((t) => `\`${sanitizeText(t.name, 40)}\``).join(", ")}. Agents choose tools by their descriptions.`);
  if (noParamDesc.length) asks.push(`**Parameter descriptions** for ${noParamDesc.length} of ${params.length} parameters (for example \`${sanitizeText(noParamDesc[0]!.tool, 40)}.${sanitizeText(noParamDesc[0]!.k, 40)}\`).`);
  const readOnly = new Set(tools.filter((t) => (t.annotations as { readOnlyHint?: boolean } | undefined)?.readOnlyHint === true).map((t) => t.name));
  const changing = drafts.filter((d) => d.autonomy === "propose" && !readOnly.has(d.name)).map((d) => `\`${sanitizeText(d.name, 40)}\``);
  const body = [`Thank you for ${name}. We use it with AI agents and would like to run it with approvals for changes and free reads.`, "",
    asks.length ? `A few small additions would make that possible for every user:` : `It already declares what each tool does: thank you. Nothing to ask.`, "",
    ...asks.map((a, i) => `${i + 1}. ${a}`), "",
    ...(changing.length ? [`Tools that look like they change things (worth a second look when annotating or documenting): ${changing.slice(0, 12).join(", ")}.`, ""] : []),
    `Context cost today: about ${cost.toLocaleString("en-US")} tokens of tool definitions sent with every agent turn.`, "",
    ...(noAnn.length ? ["<details><summary>Suggested annotations (paste and adjust)</summary>", "", "```", fixCode.trim().slice(0, 6000), "```", "", "</details>", ""] : []),
    `Happy to open a pull request if that helps. You can re-check any time with \`npx saktum check -- <start command>\` (open source, passive: it lists tools and calls none).`].join("\n");
  return { title: noAnn.length ? `Add tool annotations so agents can read freely and ask before changes` : `Small additions for agent use`, body: body + "\n", worthAsking: asks.length > 0 };
}

/* ---------------------------------------------------------- 5. GRC rows --------------------------------------------- */

const csvCell = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@\t]/.test(s) ? `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s; };
/** Evidence mapped to controls as CSV rows for GRC and audit tools (one row per framework control). */
export function grcCsv(frameworks: Framework[], o: { collectedAt?: string; evidence?: Record<string, string>; product?: string } = {}): string {
  const head = ["framework", "control", "requirement", "coverage", "saktum_evidence", "how_to_produce", "evidence_file", "collected_at", "source"];
  const rows = frameworks.flatMap((f) => f.items.map((i) => [f.name, i.ref, i.obligation, i.coverage, i.evidence, i.commands.join("; "), o.evidence?.[i.ref] ?? "", o.collectedAt ?? "", o.product ?? "Saktum"]));
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
