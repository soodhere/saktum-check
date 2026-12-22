// Commits tied to receipts (v0.24): the git commit-msg hook signs the commit's diff fingerprint (git patch-id --stable,
// which survives a rebase that does not change the diff) and adds a trailer:
//   Saktum-Receipt: v1 <signed-at> <did:key signer> <Ed25519 signature, base64url>
// In CI, `saktum commits check` lists the commits in a pull request and fails an agent-made one (its message names a
// coding agent as co-author) whose trailer is missing or does not verify: skipping the hooks shows up at merge time.
// Honest limits: an agent or person that also removes the co-author line is not detected as an agent (use
// --require all); without --signers any valid signature passes (the report names each signer).
import { verify as edVerify } from "node:crypto";
import { publicKeyFromDidKey } from "@saktum/sign";

export const RECEIPT_TRAILER = "Saktum-Receipt";
/** Coding agents that sign their commits with a co-author line (matched on the co-author's name or address). */
export const AGENT_COAUTHORS = /\b(claude|cursor|copilot|codex|devin|aider|gemini|windsurf|cline|amazon q|jules|openhands|codegen|sweep|factory|droid|amp)\b/i;

export function commitPayload(patchId: string, signedAt: string): Buffer {
  return Buffer.from(`saktum-commit-v1\n${patchId}\n${signedAt}`, "utf8");
}
export function receiptTrailer(patchId: string, signedAt: string, kid: string, sign: (data: Buffer) => Buffer): string {
  return `v1 ${signedAt} ${kid} ${sign(commitPayload(patchId, signedAt)).toString("base64url")}`;
}
export interface ParsedTrailer { signedAt: string; kid: string; sig: string }
export function parseReceiptTrailer(message: string): ParsedTrailer | undefined {
  const m = message.match(/^Saktum-Receipt:[ \t]*v1[ \t]+(\S+)[ \t]+(did:key:z[1-9A-HJ-NP-Za-km-z]+)[ \t]+([A-Za-z0-9_-]{40,200})[ \t]*$/m);
  return m ? { signedAt: m[1]!, kid: m[2]!, sig: m[3]! } : undefined;
}
/** The coding agent named as co-author, if any. */
export function agentCoauthor(message: string): string | undefined {
  for (const line of message.split("\n")) {
    const m = line.match(/^co-authored-by:\s*(.+)$/i);
    if (m && AGENT_COAUTHORS.test(m[1]!)) return m[1]!.trim().slice(0, 120);
    const l = line.match(/^made-with-agent:\s*(.+)$/i); // v0.27: the plain label the commit-msg hook adds
    if (l) return l[1]!.trim().slice(0, 120);
  }
  return undefined;
}
/** v0.27: a plain "made with an AI agent" label on commits (several jurisdictions now ask for AI-made content to be labelled). */
export const AGENT_TRAILER = "Made-with-agent";
/** The agent's display name from a co-author line ("Claude <noreply@anthropic.com>" -> "Claude"). */
export const agentName = (coauthor: string) => coauthor.replace(/<[^>]*>/g, "").trim().slice(0, 60) || "an AI agent";
export interface AgentDisclosure { saktumAgentDisclosure: "0.1"; range: string; commits: number; agentCommits: number; byAgent: Record<string, number>; withReceipts: number; text: string }
/** A short disclosure for release notes or a pull request: which commits were made with AI agents, and how many carry signed receipts. */
export function agentDisclosure(rep: CommitsReport): AgentDisclosure {
  const agentF = rep.findings.filter((f) => f.agent);
  const byAgent: Record<string, number> = {};
  for (const f of agentF) { const n = agentName(f.agent!); byAgent[n] = (byAgent[n] ?? 0) + 1; }
  const signed = agentF.filter((f) => f.state === "ok").length;
  const nonMerge = rep.findings.filter((f) => f.state !== "merge").length;
  const list = Object.entries(byAgent).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${n}`).join(", ");
  const text = agentF.length
    ? `**Made with AI agents.** ${agentF.length} of ${nonMerge} commits in this range were made with AI coding agents (${list}). ${signed} of them carry a signed Saktum receipt that ties the change to the agent's governed session; anyone can check them with \`npx saktum commits check ${rep.range}\`. People reviewed and merged every change.`
    : `**Made with AI agents.** None of the ${nonMerge} commits in this range name an AI coding agent as co-author.`;
  return { saktumAgentDisclosure: "0.1", range: rep.range, commits: nonMerge, agentCommits: agentF.length, byAgent, withReceipts: signed, text };
}
export function verifyReceiptTrailer(t: ParsedTrailer, patchId: string): boolean {
  try { return edVerify(null, commitPayload(patchId, t.signedAt), publicKeyFromDidKey(t.kid), Buffer.from(t.sig, "base64url")); }
  catch { return false; }
}

export interface CommitInfo { sha: string; message: string; patchId: string; merge: boolean }
export interface CommitFinding { sha: string; subject: string; agent?: string; state: "ok" | "missing" | "invalid" | "untrusted-signer" | "not-required" | "merge"; signer?: string }
export interface CommitsReport { saktumCommitsCheck: "0.1"; range: string; require: "agent" | "all"; commits: number; checked: number; ok: number; failed: number; findings: CommitFinding[]; passes: boolean }
/** Which commits must carry a receipt, and whether each one does. */
export function checkCommits(list: CommitInfo[], o: { range: string; require?: "agent" | "all"; signers?: string[] }): CommitsReport {
  const require = o.require ?? "agent"; const findings: CommitFinding[] = [];
  for (const c of list) {
    const subject = (c.message.split("\n")[0] ?? "").slice(0, 100); const agent = agentCoauthor(c.message);
    const base = { sha: c.sha.slice(0, 12), subject, ...(agent ? { agent } : {}) };
    if (c.merge) { findings.push({ ...base, state: "merge" }); continue; }
    const t = parseReceiptTrailer(c.message);
    if (require === "agent" && !agent) { findings.push({ ...base, state: "not-required", ...(t ? { signer: t.kid } : {}) }); continue; }
    if (!t) { findings.push({ ...base, state: "missing" }); continue; }
    if (!verifyReceiptTrailer(t, c.patchId)) { findings.push({ ...base, state: "invalid", signer: t.kid }); continue; }
    if (o.signers?.length && !o.signers.includes(t.kid)) { findings.push({ ...base, state: "untrusted-signer", signer: t.kid }); continue; }
    findings.push({ ...base, state: "ok", signer: t.kid });
  }
  const checked = findings.filter((f) => !["merge", "not-required"].includes(f.state));
  const failed = checked.filter((f) => f.state !== "ok").length;
  return { saktumCommitsCheck: "0.1", range: o.range, require, commits: list.length, checked: checked.length, ok: checked.length - failed, failed, findings, passes: failed === 0 };
}
