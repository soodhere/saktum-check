// v0.28 commands end to end: start, rules init --observe --from, hook receipts into rules suggest, approvals report and
// report --week; check -> publish -> verify; import sarif; packs new and check with it; supplier-pack and verify-pack;
// agents inventory; status --share; feedback; the reference receipts adapter; the gateway's stated reason.
import { describe, expect, it } from "vitest";
import { spawnSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { root } from "./helpers.js"; // Windows-safe (a URL pathname is "/D:/..." on Windows)
const CLI = join(root, "packages/cli/dist/main.js");
const dir = mkdtempSync(join(tmpdir(), "v28cli-"));
const env = { ...process.env, HOME: dir, SAKTUM_CACHE_DIR: join(dir, "cache"), SAKTUM_HOOK_KEY: join(dir, "hook.json"), SAKTUM_HOOK_TEST: "" };
delete (env as Record<string, string | undefined>).CLAUDECODE;
const run = (args: string[], cwd = dir, input?: string) => spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: "utf8", input, timeout: 120_000 });

describe("v0.28 commands", () => {
  it("start picks the side; rules init --observe --from writes declared defaults; hook receipts feed suggest, approvals and the weekly report", () => {
    const repo = join(dir, "repo"); mkdirSync(repo); spawnSync("git", ["init", "-q"], { cwd: repo });
    expect(run(["start"], repo).stdout).toMatch(/You run agents/);
    const prov = join(dir, "prov"); mkdirSync(prov); writeFileSync(join(prov, "package.json"), JSON.stringify({ dependencies: { "@modelcontextprotocol/sdk": "1" } }));
    expect(run(["start"], prov).stdout).toMatch(/You build tools \(package\.json depends on an MCP server SDK\)/);
    writeFileSync(join(dir, "orders.tools.json"), JSON.stringify({ tools: [{ name: "refund_order", _meta: { "io.saktum/action": "pay" } }, { name: "lookup", annotations: { readOnlyHint: true } }, { name: "misc" }] }));
    const init = run(["rules", "init", "--observe", "--from", join(dir, "orders.tools.json"), "--no-hook"], repo);
    expect(init.stdout).toMatch(/Observe mode/); expect(init.stdout).toMatch(/approval for 1 tool\(s\)[^]*1 tool\(s\) have no declaration \(orders\/misc\)/);
    const yml = readFileSync(join(repo, ".saktum/agents.yml"), "utf8");
    expect(yml).toMatch(/^mode: observe/m); expect(yml).toContain('"mcp__orders__refund_order"');
    const hook = (o: object) => run(["hook", "claude-code"], repo, JSON.stringify({ session_id: "s1", cwd: repo, ...o }));
    for (let i = 0; i < 2; i++) hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git push --force origin main" } });
    hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git push origin f1" } });
    hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "git push origin f1" } });
    expect(existsSync(join(repo, ".saktum/receipts/session-s1.jsonl"))).toBe(true);
    const s = run(["rules", "suggest", "--json"], repo); const sj = JSON.parse(s.stdout);
    expect(sj.observeMode).toBe(true);
    expect(sj.suggestions).toEqual(expect.arrayContaining([expect.objectContaining({ change: "enforce", rule: expect.stringContaining("--force") }), expect.objectContaining({ change: "keep-asking", rule: "commands.ask git push*" })]));
    expect(run(["approvals", "report", "--approvals", join(dir, "none.json")], repo).stdout).toMatch(/No approval requests/); // observe mode asks nobody
    const w = run(["report", "--html", join(dir, "week.html")], repo);
    expect(w.stdout).toMatch(/3 agent action\(s\) recorded: 0 stopped, 0 held for a person; in observe mode, rules would have stopped 2 and asked about 1/);
    expect(readFileSync(join(dir, "week.html"), "utf8")).toContain("signed and verified");
    const st = run(["status", "--share"], repo);
    expect(st.stdout).toMatch(/"side": "caller"/); expect(st.stdout).toMatch(/"rulesMode": "observe"/); expect(st.stdout).toContain("issues/new?title=Check-in");
    expect(st.stdout).not.toContain(repo);
    expect(run(["feedback", "--stopped", "too many prompts"]).stdout).toContain("Stopped%20using%3A%20too%20many%20prompts");
  }, 180_000);

  it("check, publish, verify; a scanner import that reproduces; a custom pack; a supplier pack that verifies; an inventory", () => {
    const srv = [process.execPath, CLI, "demo-server", "--story", "support"];
    const c = run(["check", "--key", join(dir, "pub.json"), "--out", join(dir, "result.json"), "--packs", join(root, "packs"), "--", ...srv]);
    expect(c.status).toBe(0);
    const result = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
    expect(result.findings.some((f: { check: string; severity: string }) => f.check === "sec.schema.data-out" && f.severity === "info")).toBe(true);
    const p = run(["publish", join(dir, "result.json"), "--ownership", "repo:acme/support-mcp", "--key", join(dir, "pub.json"), "--out", join(dir, "att.json"), "--badge", join(dir, "badge.svg")]);
    expect(p.status).toBe(0); expect(p.stdout).toContain("title=Attest%3A%20demo-support"); expect(p.stdout).toMatch(/so anyone can check that the key is yours/);
    expect(run(["verify", join(dir, "att.json")]).stdout).toMatch(/Valid attestation .*\n.*demo-support: trust [A-F]/);
    expect(run(["publish", join(dir, "result.json"), "--ownership", "nonsense"]).status).not.toBe(0);
    writeFileSync(join(dir, "a.sarif"), JSON.stringify({ version: "2.1.0", runs: [{ tool: { driver: { name: "scan", version: "1" } }, results: [{ ruleId: "R1", level: "warning", message: { text: "m" } }] }] }));
    expect(run(["import", "sarif", join(dir, "a.sarif"), "--server", "demo-support", "--out", join(dir, "i1.json")]).status).toBe(0);
    const cmp = run(["import", "sarif", join(dir, "a.sarif"), "--server", "demo-support", "--out", join(dir, "i2.json"), "--compare", join(dir, "i1.json")]);
    expect(cmp.stdout).toMatch(/Reproduced: 1 finding/); expect(run(["import", "verify", join(dir, "i2.json")]).stdout).toMatch(/^Valid/);
    expect(run(["packs", "new", "acme-policy"]).status).toBe(0);
    const own = run(["check", "--packs", join(dir, "acme-policy"), "--out", join(dir, "own.json"), "--", ...srv]);
    expect(own.status).toBe(0); expect(readFileSync(join(dir, "own.json"), "utf8")).toContain("acmepolicy.descriptions.present");
    expect(run(["packs", "digest", join(dir, "acme-policy")]).stdout).toMatch(/^sha256:[0-9a-f]{64}/);
    const sp = run(["supplier-pack", "--company", "Acme Agents", "--result", join(dir, "result.json"), "--out", join(dir, "sp"), "--key", join(dir, "pub.json")]);
    expect(sp.status).toBe(0); expect(readFileSync(join(dir, "sp/INDEX.md"), "utf8")).toMatch(/Has anyone independent checked it\? \| demo-support: L1/);
    expect(run(["verify-pack", join(dir, "sp")]).stdout).toMatch(/intact/);
    writeFileSync(join(dir, "exp.json"), JSON.stringify({ exposureFormat: "0.1", machine: "m", generatedAt: "", clients: ["Cursor"], findings: [], score: 0, level: "low", governed: 0, codingAgentRules: false, servers: [{ name: "shell", client: "Cursor", launch: "npx", package: "shell-mcp", pinned: false, governed: false, capabilities: ["runs commands"], target: "", secretsInConfig: 0 }] }));
    const inv = run(["agents", "inventory", "--exposure", join(dir, "exp.json"), "--owner", "Platform"]);
    expect(inv.stdout.split("\n")[2]).toBe("tool-server,shell,Cursor,Platform,,R3 high,runs commands,shell-mcp,npx,no,no,,,,");
  }, 240_000);

  it("the reference adapter's receipts conform, and the gateway records a stated reason and strips it before the tool runs", async () => {
    const out = join(dir, "adapter.jsonl");
    const a = spawnSync(process.execPath, [join(root, "examples/receipts-adapter/adapter.mjs"), out], { cwd: dir, env: { ...env, ADAPTER_KEY: join(dir, "adapter.pem") }, encoding: "utf8" });
    expect(a.status).toBe(0);
    expect(run(["receipts", "conform", out]).stdout).toMatch(/Conformant/);
    const receipts = join(dir, "gw.jsonl");
    const p = spawn(process.execPath, [CLI, "proxy", "--stated-reason", "--receipts", receipts, "--agent-key", join(dir, "agent.json"), "--", process.execPath, CLI, "demo-server", "--story", "support"], { cwd: dir, env });
    let buf = ""; p.stdout.on("data", (d) => { buf += d; });
    const send = (m: object) => p.stdin.write(JSON.stringify(m) + "\n");
    const waitFor = async (id: number) => { for (let i = 0; i < 200; i++) { const line = buf.split("\n").find((l) => l.includes(`"id":${id}`)); if (line) return JSON.parse(line); await new Promise((r) => setTimeout(r, 50)); } throw new Error(`no reply ${id}: ${buf.slice(0, 300)}`); };
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }); await waitFor(1);
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list" }); const list = await waitFor(2);
    const tool = list.result.tools[0];
    expect(Object.keys(tool.inputSchema.properties)).toContain("saktum_reason");
    const args = Object.fromEntries(Object.entries(tool.inputSchema.properties as Record<string, { type?: string }>).filter(([k]) => k !== "saktum_reason" && (tool.inputSchema.required ?? []).includes(k)).map(([k, v]) => [k, v.type === "number" || v.type === "integer" ? 1 : "x"]));
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: tool.name, arguments: { ...args, saktum_reason: "checking the order the customer asked about" } } }); await waitFor(3);
    p.kill();
    const entries = readFileSync(receipts, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(entries.at(-1).receipt.envelope.context.statedReason).toBe("checking the order the customer asked about");
    expect(run(["receipts", "verify", receipts]).status).toBe(0);
  }, 120_000);
});
