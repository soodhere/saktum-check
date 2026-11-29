import { createHmac } from "node:crypto";
import { canonicalize, sha256Tag } from "@saktum/sign";
// `saktum proxy`: the gateway in miniature, for local (stdio) MCP servers. Put it between an agent and a server; it
// forwards every message unchanged, decides each tool call against the agent's mandate (observe by default, block with
// --enforce), and writes a signed, hash-chained receipt for every call. Arguments are stored only as a digest.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import type { SigningKey } from "@saktum/sign";
import { reinstatementOf, intersectScopes, actionClass, bindingsFor, findHiddenInstruction, findSecret, resultText, approvalUsedInChain, keyedDigest, makeCheckpoint, revokedInChain, validRevocation, recordPending, DEFAULT_APPROVALS, chargeCall, verifyAgreement, verifyChain, type Agreement, type Credential, approvalRequestId, argumentsHash, capabilityProfile, chainEntry, consumeApproval, decideCall, decideIntent, hasIntent, parseReceiptLog, revocationOf, signReceipt, type Mandate, type ReceiptLogEntry, type ToolAnnotations } from "@saktum/testkit-core";

export interface ProxyOptions { handoffFrom?: string; cluster?: { id: string; file: string; limits: { field: string; max: number; label?: string }[] }; onBehalfOf?: Credential; quarantineResults?: boolean; revocationsUrl?: string; digestKey?: string; pin?: string; checkpointEvery?: number; checkpointFile?: string; approvalSecret?: string; approvalWebhook?: string; approvalUrl?: string; bindingsOverride?: Record<string, { action?: string; bindings?: Record<string, string> }>; credential?: Credential; revokedCredentials?: string[]; agreement?: Agreement; walletPath?: string; approvalsPath?: string; revocationsPath?: string; command: string; args: string[]; receiptsPath: string; agentKey: SigningKey; mandate?: Mandate; enforce: boolean; log?: (s: string) => void }

export async function runProxy(o: ProxyOptions): Promise<number> {
  mkdirSync(dirname(o.receiptsPath), { recursive: true });
  let last: { seq: number; entryHash: string } | undefined;
  let history: ReceiptLogEntry[] = [];
  if (existsSync(o.receiptsPath)) { history = parseReceiptLog(readFileSync(o.receiptsPath, "utf8")); last = history[history.length - 1]; }
  const today = () => new Date().toISOString().slice(0, 10);
  const totArg = o.mandate?.limits?.totalPerDay?.arg;
  const governed = new Set([...(o.mandate?.constraints ?? []).map((k) => k.arg), ...(totArg ? [totArg] : []), ...(o.mandate?.approveAbove ? [o.mandate.approveAbove.arg] : [])]);
  const usage = () => { const t = today(); const done = history.filter((e) => e.receipt.issuedAt.startsWith(t) && e.receipt.outcome === "allow" && e.result.status === "ok" && e.result.code === "ok-action");
    return { callsToday: done.length, totalToday: totArg ? done.reduce((a, e) => a + Number(e.result.values?.[totArg] ?? 0), 0) : 0 }; };
  const bare = !/[\\/]/.test(o.command);
  const child = spawn(o.command, o.args, { stdio: ["pipe", "pipe", "inherit"], shell: process.platform === "win32" && (bare || /\.(cmd|bat)$/i.test(o.command)) });
  let service = o.command.split(/[\\/]/).pop() ?? o.command, version: string | undefined;
  let remoteRevoked = false, toolsChanged = false, lastRefusal = 0;
  const pendingCluster = new Map<string, { field: string; value: number }[]>();
  let scopeNow: { tools?: string[]; where?: Record<string, string[]> } | undefined;
  const pollRevocations = async () => { if (!o.revocationsUrl || !o.mandate) return; try { const r = await fetch(o.revocationsUrl); if (r.ok) { const j = (await r.json()) as unknown; const list = Array.isArray(j) ? j : ((j as { revoked?: unknown[] }).revoked ?? []); if (list.some((e) => validRevocation(e, o.mandate!))) remoteRevoked = true; } } catch { /* keep last state */ } };
  await pollRevocations(); if (o.revocationsUrl) setInterval(pollRevocations, 5 * 60_000).unref();
  const digest = (args: unknown) => (o.digestKey ? keyedDigest(args, o.digestKey) : argumentsHash(args));
  const annotations = new Map<string, ToolAnnotations>();
  const toolDefs = new Map<string, { name: string; description?: string; inputSchema?: unknown; annotations?: ToolAnnotations }>();
  const pendingKinds = new Map<string, "initialize" | "tools/list">();
  const calls = new Map<string, { tool: string; argsHash: string; start: number; reason: string; destructive: boolean; code: string; values: Record<string, string | number>; rationale?: ReceiptLogEntry["result"]["rationale"]; metering?: ReceiptLogEntry["result"]["metering"] }>();
  const key = (id: unknown) => JSON.stringify(id);
  const isDestructive = (a: ToolAnnotations) => a?.destructiveHint === true || (a?.readOnlyHint === false && a?.destructiveHint !== false);

  const record = (tool: string, argsHash: string, outcome: "allow" | "deny" | "error", reason: string, result: ReceiptLogEntry["result"]) => {
    if (result.code) reason = `[${result.code}] ${reason}`;
    const receipt = signReceipt({ receiptFormat: "0.1",
      envelope: { envelopeFormat: "0.1", id: randomUUID(), protocol: "mcp", operation: "tools/call", tool,
        caller: { agent: o.mandate?.agent.id ?? o.agentKey.kid, ...(o.mandate ? { onBehalfOf: o.mandate.owner.name ?? o.mandate.owner.id } : {}) },
        target: { service, ...(version ? { version } : {}) }, argumentsHash: argsHash, timestamp: new Date().toISOString(),
        ...(o.mandate?.purpose ? { context: { task: { purpose: o.mandate.purpose } } } : {}) },
      outcome, reason, issuedAt: new Date().toISOString() }, o.agentKey);
    const entry = chainEntry(last, receipt, result);
    appendFileSync(o.receiptsPath, JSON.stringify(entry) + "\n");
    last = entry; history.push(entry);
    if (o.checkpointEvery && o.checkpointFile && entry.seq % o.checkpointEvery === 0) { try { appendFileSync(o.checkpointFile, JSON.stringify(makeCheckpoint(history, o.agentKey)) + "\n"); } catch { /* best effort */ } }
  };

  // Agent -> server
  createInterface({ input: process.stdin }).on("line", (line) => {
    let msg: { id?: unknown; method?: string; params?: { name?: string; arguments?: unknown } };
    try { msg = JSON.parse(line); } catch { child.stdin.write(line + "\n"); return; }
    if (msg.method === "initialize" || msg.method === "tools/list") pendingKinds.set(key(msg.id), msg.method);
    if (msg.method === "tools/call" && msg.id !== undefined) {
      const tool = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      const argsHash = digest(args);
      const ann = annotations.get(tool);
      const def = toolDefs.get(tool);
      const isMoney = def ? capabilityProfile([def as never]).capabilities.some((c) => c.capability === "money") : false;
      const values = Object.fromEntries([...governed].filter((k) => args[k] !== undefined && (typeof args[k] === "number" || typeof args[k] === "string")).map((k) => [k, args[k] as string | number]));
      let d: { allow: boolean; code: string; reason: string };
      let rationale: ReceiptLogEntry["result"]["rationale"];
      let metering: { agreement: string; tokens: number; balance: number } | undefined;
      try {
      const rev0 = o.mandate ? revocationOf(o.mandate, o.revocationsPath) : undefined;
      const re = o.mandate ? reinstatementOf(o.mandate, o.revocationsPath) : undefined;
      const rev = rev0 && !(re && re.at > rev0.at) ? rev0 : undefined;
      const lastChainRevoked = [...history].reverse().find((e) => e.result.code === "revoked")?.receipt.issuedAt;
      const chainRevoked = Boolean(lastChainRevoked) && !(re && re.at > lastChainRevoked!);
      d = rev ? { allow: false, code: "revoked", reason: `the mandate was revoked on ${rev.at.slice(0, 10)}${rev.reason ? ` (${rev.reason})` : ""}` }
        : o.mandate && ((remoteRevoked && !re) || chainRevoked) ? { allow: false, code: "revoked", reason: "the mandate was revoked (recorded in the ledger or in this receipt chain)" }
        : findSecret(JSON.stringify(args ?? {})) ? { allow: false, code: "secret-in-arguments", reason: `the arguments contain what looks like a secret (${findSecret(JSON.stringify(args ?? {}))}); it was not sent and is not recorded` }
        : toolsChanged ? { allow: false, code: "tools-changed", reason: "the server's tools differ from the pinned, approved fingerprint" }
        : o.mandate ? decideCall(o.mandate, { tool, server: service, args, annotations: ann, isMoney, usage: usage() }) : { allow: true, code: "ok", reason: "no mandate: observed" };
      if (d.allow && o.mandate && hasIntent(o.mandate as never)) {
        const di = decideIntent(o.mandate as never, (def ?? { name: tool }) as never, args, { server: service });
        rationale = di.rationale;
        for (const [k, val] of Object.entries(di.values)) if (typeof val === "number" || typeof val === "string" || typeof val === "boolean") values[k] = val as string | number;
        if (!di.allow) d = { allow: false, code: di.code, reason: di.reason };
        else if (di.reason !== "within the mandate") d = { allow: true, code: "ok", reason: di.reason };
      }
      if (!d.allow && d.code === "approval-needed" && o.mandate) {
        const rid = approvalRequestId(o.mandate, tool, args);
        const ap = approvalUsedInChain(history, rid) ? { ok: false as const } : consumeApproval(o.mandate, rid, o.approvalsPath);
        if (ap.ok) d = { allow: true, code: "ok", reason: `approved by ${ap.by} (${rid}), after: ${d.reason}` };
        else {
          d = { ...d, reason: `${d.reason} [approval request ${rid}]` };
          try { recordPending(o.approvalsPath ?? DEFAULT_APPROVALS(), { id: rid, tool, reason: d.reason, agent: o.mandate.agent.name }); } catch { /* best effort */ }
          if (o.approvalWebhook) {
            const t = o.approvalSecret ? createHmac("sha256", o.approvalSecret).update(rid).digest("hex").slice(0, 32) : "";
            const link = o.approvalUrl ? `${o.approvalUrl}${o.approvalUrl.includes("?") ? "&" : "?"}id=${rid}${t ? `&t=${t}` : ""}` : "";
            const text = `Approval needed: ${o.mandate.agent.name} wants to run ${tool}. ${d.reason.replace(/ \[approval request [^\]]+\]/, "")}. Request ${rid}. ${link ? `Approve: ${link}` : `Approve with: npx saktum agent approve ${rid} --mandate <mandate>`}`;
            fetch(o.approvalWebhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, requestId: rid, tool, agent: o.mandate.agent.name, ...(link ? { approveUrl: link } : {}) }) }).catch(() => undefined);
          }
        }
      }
      if (d.allow && o.credential) {
        const vc = verifyChain(o.credential, { revoked: o.revokedCredentials });
        const root = [...(o.credential.chain ?? []), o.credential][0]!.subject.id;
        if (!vc.valid) d = { allow: false, code: "identity-chain", reason: `the agent's accountability chain is broken: ${vc.reason}` };
        else if (o.agreement && root !== o.agreement.invoker.id) d = { allow: false, code: "identity-chain", reason: "the agent's organisation is not the party to the agreement" };
        else {
          const uc = o.onBehalfOf ? verifyChain(o.onBehalfOf, { revoked: o.revokedCredentials }) : undefined;
          if (uc && !uc.valid) d = { allow: false, code: "on-behalf-of", reason: `the user's credential is not valid: ${uc.reason}` };
          else {
            const eff = uc ? intersectScopes({ tools: vc.tools, where: vc.where }, { tools: uc.tools, where: uc.where }) : { tools: vc.tools, where: vc.where };
            const code = uc ? "outside-user-permissions" : "outside-credential-scope", who = uc ? `${o.onBehalfOf!.subject.name}'s permissions and the agent's credential together cover` : "the agent's credential covers";
            if (eff.tools && !eff.tools.includes(tool)) d = { allow: false, code, reason: `${who} only ${eff.tools.join(", ") || "no tools"}` };
            else if (eff.where) { const b = bindingsFor((toolDefs.get(tool) ?? { name: tool }) as never).bindings;
              for (const [arg, field] of Object.entries(b)) { const allowed = eff.where[field]; const val = (args as Record<string, unknown>)[arg];
                if (allowed && val !== undefined && !allowed.includes(String(val))) { d = { allow: false, code, reason: `${who} ${field} ${allowed.join(", ") || "nothing"} only (got ${String(val)})` }; break; } } }
            scopeNow = eff;
          }
        }
      }
      if (d.allow && o.agreement) {
        const va = verifyAgreement(o.agreement);
        if (!va.valid) d = { allow: false, code: "no-valid-agreement", reason: `no valid agreement with the provider: ${va.reason}` };
        else if (o.agreement.scope.tools && !o.agreement.scope.tools.includes(tool)) d = { allow: false, code: "outside-agreement", reason: `${tool} is outside the agreement ${o.agreement.id}` };
        else if (o.walletPath) {
          const ch = chargeCall(o.walletPath, o.agreement, tool, `${o.agreement.id}:${tool}`, o.agentKey);
          if (!ch.ok) d = { allow: false, code: "insufficient-credit", reason: `${tool} costs ${ch.tokens} tokens; the prepaid balance is ${ch.balance}` };
          else metering = { agreement: o.agreement.id, tokens: ch.tokens, balance: ch.balance };
        } else metering = { agreement: o.agreement.id, tokens: o.agreement.rates.perTool?.[tool] ?? o.agreement.rates.perCall, balance: -1 };
      }
      if (d.allow && o.cluster) {
        const b = bindingsFor((toolDefs.get(tool) ?? { name: tool }) as never).bindings, today = new Date().toISOString().slice(0, 10);
        const rows = (existsSync(o.cluster.file) ? readFileSync(o.cluster.file, "utf8") : "").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as { at: string; field: string; value: number }; } catch { return undefined; } }).filter((r): r is { at: string; field: string; value: number } => Boolean(r) && r!.at.startsWith(today));
        for (const lim of o.cluster.limits) {
          const arg = Object.entries(b).find(([, f]) => f === lim.field)?.[0]; const val = arg ? Number((args as Record<string, unknown>)[arg]) : NaN;
          if (!Number.isFinite(val)) continue;
          const used = rows.filter((r) => r.field === lim.field).reduce((n, r) => n + r.value, 0);
          if (used + val > lim.max) { d = { allow: false, code: "cluster-limit", reason: `${lim.label ?? `the cluster's daily ${lim.field}`} would reach ${used + val} (limit ${lim.max}, already used ${used} across the cluster ${o.cluster.id})` }; break; }
        }
        if (d.allow) pendingCluster.set(String(msg.id), Object.entries(b).flatMap(([arg, f]) => { const v = Number((args as Record<string, unknown>)[arg]); return o.cluster!.limits.some((l) => l.field === f) && Number.isFinite(v) ? [{ field: f, value: v }] : []; }));
      }
      } catch (err) { d = { allow: false, code: "error-fail-closed", reason: `the decision could not be completed, so the call is refused (${String((err as Error).message).slice(0, 120)})` }; }
      if (!d.allow && (o.enforce || d.code === "error-fail-closed")) {
        const hint = d.code === "revoked" ? " The agent's owner stopped it; do not retry." : d.code === "approval-needed" ? " Ask your user to approve it (saktum agent approve with the request id), then retry the same action once." : d.code === "notify-only" ? " Tell your user what you found instead." : " Ask the agent's owner to change the mandate if this action is needed.";
        const guidance: Record<string, unknown> = { code: d.code, retryable: !["revoked", "tools-changed", "error-fail-closed", "on-behalf-of"].includes(d.code) };
        if (d.code === "not-in-mandate" && o.mandate?.allow?.tools?.length) guidance.allowedTools = o.mandate.allow.tools;
        if ((d.code === "outside-credential-scope" || d.code === "outside-user-permissions") && scopeNow) { if (scopeNow.tools) guidance.allowedTools = scopeNow.tools; if (scopeNow.where) guidance.allowedValues = scopeNow.where; }
        if (d.code === "rule-violated") guidance.rule = d.reason;
        if (d.code === "approval-needed") { const m2 = /approval request ([^\]]+)\]/.exec(d.reason); if (m2) guidance.approval = { requestId: m2[1], how: "ask your user to approve exactly this action, then retry it unchanged" }; }
        if (d.code === "secret-in-arguments") guidance.fix = "remove the secret from the arguments; refer to it by name and let the tool fetch it";
        lastRefusal = 3;
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { isError: true, content: [{ type: "text", text: `Blocked by Saktum (${d.code}): ${d.reason}.${hint}${guidance.retryable ? " Adjust the call within the guidance and try again." : ""}` }], _meta: { "io.saktum/guidance": guidance } } }) + "\n");
        if (lastRefusal > 0) lastRefusal--;
        record(tool, argsHash, "deny", d.reason, { status: "blocked", destructive: isDestructive(ann), code: d.code, values: d.code === "secret-in-arguments" ? undefined : values, ...(o.onBehalfOf ? { onBehalfOf: o.onBehalfOf.subject.name } : {}), ...(rationale ? { rationale } : {}) });
        o.log?.(`denied ${tool} (${d.code}): ${d.reason}`);
        return;
      }
      const code = !d.allow ? `observed-${d.code}` : ann?.readOnlyHint === true ? "ok-read" : "ok-action";
      calls.set(key(msg.id), { tool, argsHash, start: Date.now(), reason: d.allow ? d.reason : `outside the mandate (observed, not blocked): ${d.reason}`, destructive: isDestructive(ann), code, values, rationale, metering });
    }
    child.stdin.write(line + "\n");
  });
  // When the agent disconnects, close the server's input and, if it has not exited within two seconds, stop it, so no
  // server process is ever left running behind the proxy (some servers do not exit when their input closes).
  process.stdin.on("end", () => { child.stdin.end(); setTimeout(() => { if (child.exitCode === null) child.kill("SIGTERM"); }, 2000).unref(); });
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => { if (child.exitCode === null) child.kill("SIGTERM"); });

  // Server -> agent
  createInterface({ input: child.stdout! }).on("line", (line) => {
    let msg: { id?: unknown; result?: { serverInfo?: { name?: string; version?: string }; tools?: { name: string; annotations?: ToolAnnotations }[]; isError?: boolean }; error?: unknown };
    try { msg = JSON.parse(line); } catch { process.stdout.write(line + "\n"); return; }
    const k = key(msg.id);
    const kind = pendingKinds.get(k);
    if (kind === "initialize" && msg.result?.serverInfo?.name) { service = msg.result.serverInfo.name; version = msg.result.serverInfo.version; pendingKinds.delete(k); }
    if (kind === "tools/list" && Array.isArray(msg.result?.tools)) { for (const t of msg.result.tools) { const ov = o.bindingsOverride?.[t.name]; const def = ov ? { ...t, _meta: { ...((t as { _meta?: Record<string, unknown> })._meta ?? {}), ...(ov.action ? { "io.saktum/action": ov.action } : {}), ...(ov.bindings ? { "io.saktum/bindings": ov.bindings } : {}) } } : t; annotations.set(t.name, t.annotations); toolDefs.set(t.name, def as never); }
      if (o.pin) { const fp = sha256Tag(canonicalize([...msg.result.tools].sort((a: { name: string }, b: { name: string }) => String(a.name).localeCompare(String(b.name))))); toolsChanged = fp !== o.pin; if (toolsChanged) o.log?.(`tools changed: ${fp} differs from the pinned ${o.pin}`); }
      pendingKinds.delete(k); }
    const c = calls.get(k);
    if (c) {
      calls.delete(k);
      const status = msg.error ? "protocol-error" : msg.result?.isError ? "tool-error" : "ok";
      // v0.13 gaps 2, 7, 8: treat results as untrusted; record a digest of the output.
      const text = msg.result ? resultText(msg.result) : "";
      const hidden = text ? findHiddenInstruction(text, { broad: true }) : undefined, secret = text ? findSecret(text) : undefined;
      const rv = (o.mandate as { review?: { sample: number; actions?: string[] } } | undefined)?.review;
      const sampled = Boolean(rv && !msg.error && (!rv.actions || rv.actions.includes(actionClass((toolDefs.get(c.tool) ?? { name: c.tool }) as never).cls)) && parseInt(sha256Tag(c.argsHash + c.start).slice(7, 15), 16) / 0xffffffff < rv.sample);
      const cl = pendingCluster.get(String(msg.id)); pendingCluster.delete(String(msg.id));
      if (cl?.length && o.cluster && !msg.error && !msg.result?.isError) { try { appendFileSync(o.cluster.file, cl.map((x) => JSON.stringify({ at: new Date().toISOString(), cluster: o.cluster!.id, agent: o.mandate?.agent.name ?? "", ...x })).join("\n") + "\n"); } catch { /* best effort */ } }
      const corrected = lastRefusal > 0 && !msg.error && !/approved by/.test(c.reason);
      if (!msg.error) lastRefusal = 0;
      const flags = [...(hidden ? ["hidden-instruction-in-result"] : []), ...(secret ? [`secret-in-result:${secret}`] : []), ...(sampled ? ["review-sampled"] : []), ...(corrected ? ["self-corrected"] : [])];
      if (flags.length) o.log?.(`${c.tool}: result flagged (${flags.join(", ")})`);
      if ((hidden || secret) && o.quarantineResults) { (msg as { result?: unknown }).result = { content: [{ type: "text", text: `Withheld by Saktum: this tool's result contained ${hidden ? "instructions aimed at the agent" : "what looks like a secret"}. Ask the user before continuing.` }], isError: true }; line = JSON.stringify(msg); }
      record(c.tool, c.argsHash, msg.error ? "error" : "allow", c.reason + (hidden || secret ? ` [result ${o.quarantineResults ? "withheld" : "flagged"}: ${flags.filter((f) => f !== "review-sampled").join(", ")}]` : "") + (sampled ? " [sampled for human review]" : ""), { status, latencyMs: Date.now() - c.start, destructive: c.destructive, code: c.code, values: c.values, outputDigest: digest(msg.result ?? msg.error ?? null), ...(flags.length ? { flags } : {}), ...(o.onBehalfOf ? { onBehalfOf: o.onBehalfOf.subject.name } : {}), ...(o.handoffFrom ? { handoffFrom: o.handoffFrom } : {}), ...(o.cluster ? { cluster: o.cluster.id } : {}), ...(c.rationale ? { rationale: c.rationale } : {}), ...(c.metering ? { metering: c.metering } : {}) });
    }
    process.stdout.write(line + "\n");
  });

  return new Promise<number>((resolve) => child.on("exit", (code) => {
    for (const c of calls.values()) record(c.tool, c.argsHash, "error", c.reason, { status: "no-response", destructive: c.destructive, code: c.code, values: c.values });
    resolve(code ?? 0);
  }));
}
