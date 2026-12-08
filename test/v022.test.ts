// v0.22: closing the gaps from the competitive review. Package installs by agents, approved MCP servers, Cursor and
// generic hooks, git hooks, organisation rules and managed settings, exposure skills/mixed trust/agent maps, and the
// opt-in count of verified agent calls.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  packageInstalls, packageLookalike, osvCheck, parseRepoRules, decideToolUse, DEFAULT_RULES_YAML, mergeRules, cursorHookInput, cursorHookOutput, genericHookInput,
  parsePushLines, gitPrePush, gitPreCommit, gitHookScript, managedSettings, managedSettingsPath, callsContribution, callsContributionUrl, assessExposure, mergeExposure,
  agentMaps, exposureContribution, signReceipt, chainEntry, type ConfiguredServer, type ReceiptLogEntry, type HookInput
} from "@saktum/testkit-core";
import { generateSigningKey as generateKey } from "@saktum/sign";
import { renderExposure } from "@saktum/report";
import { root } from "./helpers.js";
import { withCursorHook } from "../packages/cli/src/v022cmd.js";

const self = ["--import", pathToFileURL(root + "node_modules/tsx/dist/loader.mjs").href, root + "packages/cli/src/main.ts"];
const cli = (args: string[], o: { cwd?: string; input?: string; env?: Record<string, string> } = {}) =>
  spawnSync(process.execPath, [...self, ...args], { cwd: o.cwd ?? root, input: o.input, encoding: "utf8", timeout: 120_000, env: { ...process.env, ...o.env } });
const rules = parseRepoRules(DEFAULT_RULES_YAML);
const bash = (command: string, r = rules): ReturnType<typeof decideToolUse> => decideToolUse({ tool_name: "Bash", tool_input: { command } }, r, "/repo");
const STRIPE = "sk_live_" + "51H8tB2eZvKYlo2C0aBcDeFgHiJkLmNoPqRsTuVwXyZ01234";

describe("package installs by coding agents", () => {
  it("reads which packages a command installs, across ecosystems", () => {
    const names = (c: string) => packageInstalls(c).map((p) => `${p.ecosystem}:${p.name}${p.version ? `@${p.version}` : ""}`);
    expect(names("npm install react lodash@4.17.21 --save-dev")).toEqual(["npm:react", "npm:lodash@4.17.21"]);
    expect(names("pnpm add -D @types/node")).toEqual(["npm:@types/node"]);
    expect(names("npx -y @modelcontextprotocol/server-memory")).toEqual(["npm:@modelcontextprotocol/server-memory"]);
    expect(names("pip install requests==2.31.0 'flask>=3' -r requirements.txt")).toEqual(["PyPI:requests@2.31.0", "PyPI:flask"]);
    expect(names("python -m pip install --upgrade numpy && uv add pandas")).toEqual(["PyPI:numpy", "PyPI:pandas"]);
    expect(names("cargo add serde_json && gem install rails && go get github.com/gin-gonic/gin@v1.9.1")).toEqual(["crates.io:serde_json", "RubyGems:rails", "Go:github.com/gin-gonic/gin@1.9.1"]);
    expect(names("npm install ./local.tgz && pip install -e . && npm ci")).toEqual([]);
  });
  it("flags names that imitate popular packages (swapped letters count as one typo), not legitimate ones", () => {
    const like = (eco: "npm" | "PyPI" | "crates.io", name: string) => packageLookalike({ ecosystem: eco, name });
    expect(like("PyPI", "reqeusts")).toBe("requests"); expect(like("PyPI", "pandsa")).toBe("pandas"); expect(like("npm", "loadsh")).toBe("lodash");
    expect(like("npm", "expres")).toBe("express"); expect(like("crates.io", "serde_jsn")).toBe("serde_json");
    expect(like("npm", "@modelcontextprotocol/server-filesystme")).toBe("@modelcontextprotocol/server-filesystem");
    for (const ok of ["react", "preact", "@types/express", "chalk-animation", "fastapi", "typescript"]) expect(like(ok === "fastapi" ? "PyPI" : "npm", ok)).toBeUndefined();
    expect(packageLookalike({ ecosystem: "npm", name: "expres" }, ["expres"])).toBeUndefined();
  });
  it("asks before a look-alike install under the default rules", () => {
    const d = bash("npm i expres"); expect(d.decision).toBe("ask"); expect(d.rule).toBe("packages.lookalike");
    expect(bash("npm install react").decision).toBe("none");
    const off = parseRepoRules(DEFAULT_RULES_YAML.replace("lookalike: ask", "lookalike: off")); expect(bash("npm i expres", off).decision).toBe("none");
  });
  it("looks up exact versions in OSV (names and versions only), skips unversioned installs, and reports when OSV is unreachable", async () => {
    let body = "";
    const fake = (async (_u: string, init: { body: string }) => { body = init.body; return { ok: true, json: async () => ({ results: [{ vulns: [{ id: "GHSA-xxxx" }] }, {}] }) }; }) as unknown as typeof fetch;
    const hits = await osvCheck(packageInstalls("npm i lodash@4.17.15 react@18.2.0 left-pad"), { fetchImpl: fake });
    expect(hits).toEqual([{ ref: expect.objectContaining({ name: "lodash", version: "4.17.15" }), ids: ["GHSA-xxxx"] }]);
    expect(JSON.parse(body).queries).toHaveLength(2); expect(body).not.toContain("left-pad");
    expect(await osvCheck(packageInstalls("npm i react"), { fetchImpl: fake })).toEqual([]);
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await osvCheck(packageInstalls("npm i lodash@4.17.15"), { fetchImpl: down })).toBeUndefined();
  });
});

describe("rules: approved servers, git, defaults", () => {
  it("asks before tools from MCP servers not on the approved list (empty list: no check)", () => {
    const r = parseRepoRules(DEFAULT_RULES_YAML.replace("  approved: []           # empty: no check", "  approved: [github, \"mem*\"]"));
    const mcp = (t: string) => decideToolUse({ tool_name: t, tool_input: {} }, r, "/repo");
    expect(mcp("mcp__github__get_issue").decision).toBe("none"); expect(mcp("mcp__memory__read").decision).toBe("none");
    const s = mcp("mcp__slack__post_message"); expect(s.decision).toBe("ask"); expect(s.rule).toBe("servers.approved"); expect(s.reason).toContain("saktum request");
    expect(decideToolUse({ tool_name: "mcp__slack__post", tool_input: {} }, rules, "/repo").decision).toBe("none");
  });
  it("asks before skipping git hooks, and reads older rules files with safe defaults", () => {
    expect(bash("git commit --no-verify -m x").decision).toBe("ask");
    const old = parseRepoRules("version: 1\ncommands:\n  deny: []\n");
    expect(old.packages).toEqual({ lookalike: "ask", vulnerable: "ask", osv: false, allow: [] });
    expect(old.servers).toEqual({ approved: [], unlisted: "ask" }); expect(old.git).toEqual({ protectedBranches: ["main", "master"], forcePush: "deny", secrets: "deny" });
    expect(() => parseRepoRules("version: 1\npackages:\n  lookalike: maybe\n")).toThrow(/packages.lookalike/);
    expect(() => parseRepoRules("version: 1\npackages:\n  osv: sometimes\n")).toThrow(/packages.osv/);
    expect(parseRepoRules("version: 1\npackages:\n  osv: on\n").packages.osv).toBe(true);
  });
  it("merges organisation and repository rules so the result is at least as strict as each", () => {
    const org = parseRepoRules("version: 1\nmode: enforce\nsecrets: deny\ncommands:\n  deny: [\"terraform destroy*\"]\nservers:\n  approved: [github, slack]\n  unlisted: deny\n");
    const repo = parseRepoRules("version: 1\nmode: observe\nsecrets: off\ncommands:\n  ask: [\"git push*\"]\nservers:\n  approved: [github, jira]\nreceipts: .saktum/receipts/\n");
    const m = mergeRules(org, repo);
    expect(m.mode).toBe("enforce"); expect(m.secrets).toBe("deny"); expect(m.commands.deny).toContain("terraform destroy*"); expect(m.commands.ask).toContain("git push*");
    expect(m.servers.approved).toEqual(["github"]); expect(m.servers.unlisted).toBe("deny"); expect(m.receipts).toBe(".saktum/receipts/");
    expect(decideToolUse({ tool_name: "mcp__jira__create", tool_input: {} }, m, "/r").decision).toBe("deny");
  });
});

describe("other coding agents", () => {
  it("translates Cursor hook events and answers in Cursor's format", () => {
    const sh = cursorHookInput({ hook_event_name: "beforeShellExecution", command: "git push --force origin main", cwd: "/repo", conversation_id: "c1" })!;
    expect(sh).toMatchObject({ tool_name: "Bash", session_id: "c1" });
    const d = decideToolUse(sh, rules, "/repo");
    const out = JSON.parse(cursorHookOutput(d, "enforce", "beforeShellExecution"));
    expect(out.permission).toBe("deny"); expect(out.userMessage).toContain("Saktum"); expect(out.agentMessage).toContain("safer");
    expect(JSON.parse(cursorHookOutput(d, "observe", "beforeShellExecution")).permission).toBe("allow");
    const mcp = cursorHookInput({ hook_event_name: "beforeMCPExecution", tool_name: "post message", server: "slack", tool_input: "{\"text\":\"hi\"}" })!;
    expect(mcp.tool_name).toBe("mcp__slack__post_message"); expect(mcp.tool_input).toEqual({ text: "hi" });
    const read = cursorHookInput({ hook_event_name: "beforeReadFile", file_path: "/repo/.env" })!;
    expect(JSON.parse(cursorHookOutput(decideToolUse(read, rules, "/repo"), "enforce", "beforeReadFile")).permission).toBe("deny");
    expect(JSON.parse(cursorHookOutput({ decision: "ask", reason: "x" }, "enforce", "beforeReadFile")).permission).toBe("deny");  // reads cannot ask in Cursor
    expect(cursorHookInput({ hook_event_name: "afterFileEdit", file_path: "a.ts" })!.hook_event_name).toBe("PostToolUse");
    expect(cursorHookInput({ hook_event_name: "beforeSubmitPrompt" })).toBeUndefined();
  });
  it("adds the Cursor hooks idempotently, keeping other hooks", () => {
    const a = withCursorHook({ hooks: { stop: [{ command: "x" }] } }, "saktum hook cursor");
    expect(a.changed).toBe(true); expect(Object.keys(a.json.hooks as object)).toEqual(expect.arrayContaining(["stop", "beforeShellExecution", "beforeMCPExecution", "beforeReadFile", "afterFileEdit"]));
    expect(withCursorHook(a.json, "saktum hook cursor").changed).toBe(false);
  });
  it("reads a generic hook input in three shapes", () => {
    expect(genericHookInput({ command: "ls" })!.tool_name).toBe("Bash");
    expect(genericHookInput({ tool: "Read", input: { file_path: ".env" } })!.tool_input).toEqual({ file_path: ".env" });
    expect(genericHookInput({ tool_name: "Write", tool_input: {} })!.tool_name).toBe("Write");
    expect(genericHookInput({ nothing: 1 })).toBeUndefined();
  });
});

describe("git hooks (the backstop for every agent and person)", () => {
  const anc = (pairs: string[][]) => (a: string, b: string) => pairs.some(([x, y]) => x === a && y === b);
  it("refuses rewriting or deleting a protected branch, allows fast-forwards and other branches", () => {
    const L = (s: string) => parsePushLines(s);
    expect(gitPrePush(L("refs/heads/main aaa refs/heads/main bbb"), rules, anc([])).decision).toBe("deny");
    expect(gitPrePush(L("refs/heads/main aaa refs/heads/main bbb"), rules, anc([["bbb", "aaa"]])).decision).toBe("none");
    expect(gitPrePush(L("refs/heads/main 0000000 refs/heads/main bbb"), rules, anc([])).rule).toBe("git.protected_branches");
    expect(gitPrePush(L("refs/heads/feature aaa refs/heads/feature bbb"), rules, anc([])).decision).toBe("none");
    expect(gitPrePush(L("refs/heads/main aaa refs/heads/main 0000000"), rules, anc([])).decision).toBe("none");
    const off = parseRepoRules("version: 1\ngit:\n  force_push: off\n"); expect(gitPrePush(L("refs/heads/main a refs/heads/main b"), off, anc([])).decision).toBe("none");
  });
  it("refuses commits that add credentials, except in test fixtures, and never outputs the value", () => {
    const diff = `+++ b/app/cfg.py\n@@ -0,0 +1 @@\n+key = "${STRIPE}"\n+++ b/test/fixture.py\n@@ -0,0 +1 @@\n+key = "${STRIPE}"\n`;
    const r = gitPreCommit(diff, rules);
    expect(r.decision.decision).toBe("deny"); expect(r.hits).toEqual([{ file: "app/cfg.py", kind: expect.any(String) }]);
    expect(JSON.stringify(r)).not.toContain(STRIPE.slice(10));
    expect(gitPreCommit("+++ b/a.txt\n+hello\n", rules).decision.decision).toBe("none");
  });
  it("hook scripts block only on a rule (exit 3) and let git continue when saktum cannot run", () => {
    const s = gitHookScript("pre-push", "saktum");
    expect(s).toContain("saktum hook git pre-push"); expect(s).toContain('"$code" -eq 3'); expect(s).toContain("not blocking");
  });
});

describe("organisation rollout", () => {
  it("managed settings turn the hook on for every developer, with organisation rules", () => {
    const j = managedSettings({ saktum: "saktum", orgRules: "/etc/saktum/agents.yml", onlyManagedHooks: true }) as { hooks: Record<string, { hooks: { command: string }[] }[]>; allowManagedHooksOnly: boolean };
    expect(j.hooks.PreToolUse![0]!.hooks[0]!.command).toBe('saktum hook claude-code --org-rules "/etc/saktum/agents.yml"');
    expect(j.hooks.PostToolUse).toHaveLength(1); expect(j.allowManagedHooksOnly).toBe(true);
    expect(managedSettingsPath("linux")).toBe("/etc/claude-code/managed-settings.json");
    expect(managedSettingsPath("macos")).toBe("/Library/Application Support/ClaudeCode/managed-settings.json");
    expect(managedSettingsPath("windows")).toBe("C:\\Program Files\\ClaudeCode\\managed-settings.json");
  });
});

describe("exposure: skills, mixed trust, agent maps", () => {
  const srv = (name: string, x: Partial<ConfiguredServer>, client = "Claude Code (project app)"): ConfiguredServer => ({ client, file: "/h/.claude.json", name, ...x });
  const servers = [srv("github", { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] }), srv("db", { command: "saktum", args: ["proxy", "--", "npx", "-y", "@modelcontextprotocol/server-postgres@0.6.2"] })];
  const skills = [{ name: "deploy", source: "user skills", scripts: 2, hidden: false }, { name: "notes", source: "plugin skills", scripts: 0, hidden: true }];
  const r = assessExposure({ machine: "m", servers, settings: [], skills });
  it("finds hidden skill instructions, skills with scripts, and governed next to ungoverned servers", () => {
    const ids = r.findings.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(["EXP-SKILL-HIDDEN", "EXP-SKILLS", "EXP-MIXED-TRUST"]));
    expect(r.findings.find((f) => f.id === "EXP-SKILLS")!.items).toEqual(["deploy (user skills): 2 script file(s)"]);
    expect(r.skills).toBe(2);
  });
  it("draws each agent as parts with one headline, and a plain story", () => {
    const a = r.agents!.find((x) => x.client === "Claude Code")!;
    const st = (p: string) => a.parts.find((x) => x.part === p)!.status;
    expect(st("Inputs")).toBe("exposed"); expect(st("Instructions")).toBe("exposed"); expect(st("Data")).toBe("exposed"); expect(st("Tools")).toBe("none");
    expect(a.exposed).toBeGreaterThanOrEqual(4); expect(a.total).toBeGreaterThanOrEqual(a.exposed);
    expect(r.story).toMatch(/^Claude Code: \d of \d parts exposed/);
    expect(agentMaps([], [], [])).toEqual([]);
    const clean = assessExposure({ machine: "m", servers: [servers[1]!], settings: [] });
    expect(clean.story).toContain("every risky one is governed");
  });
  it("merges maps across machines (worst case), renders the map, and contributes only fixed labels", () => {
    const org = mergeExposure([r, assessExposure({ machine: "n", servers: [servers[1]!], settings: [] })]);
    expect(org.agents![0]!.exposed).toBeGreaterThan(0); expect(org.story).toContain("across 2 machines");
    const html = renderExposure(org, { activity: [{ name: "billing", summary: { calls: 12, blocked: 2, asked: 1, askedThenRan: 1, logs: [{ outcome: "VERIFIED" }] } }] });
    expect(html).toContain("parts exposed"); expect(html).toContain("Coding-agent activity"); expect(html).toContain("billing");
    const c = exposureContribution(r, "0.22.0"); expect(Object.keys(c.findings)).toEqual(expect.arrayContaining(["EXP-SKILL-HIDDEN", "EXP-MIXED-TRUST"]));
    expect(JSON.stringify(c)).not.toContain("deploy"); expect(JSON.stringify(c)).not.toContain("github");
  });
});

describe("opt-in count of verified agent calls", () => {
  it("counts decisions in logs that verify, with fixed labels only", () => {
    const key = generateKey();
    const entry = (prev: ReceiptLogEntry | undefined, tool: string, outcome: "allow" | "deny", flags: string[] = []): ReceiptLogEntry => chainEntry(prev, signReceipt({ receiptFormat: "0.1",
      envelope: { envelopeFormat: "0.1", id: Math.random().toString(36), protocol: "agent-tool", operation: "PreToolUse", tool, caller: { agent: key.kid }, target: { service: "claude-code" }, argumentsHash: "sha256:x", timestamp: new Date().toISOString() },
      outcome, reason: "secret-sounding reason", issuedAt: new Date().toISOString() }, key), { status: outcome === "deny" ? "blocked" : "ok", ...(flags.length ? { flags } : {}) });
    const a = entry(undefined, "Bash", "deny"); const b = entry(a, "mcp__billing__refund", "allow", ["approval-requested"]);
    const tampered = [{ ...a, receipt: { ...a.receipt, outcome: "allow" as const } }];
    const c = callsContribution([[a, b], tampered], "0.22.0", new Date("2026-12-07T12:00:00Z"));
    expect(c).toMatchObject({ verifiedCalls: 2, calls: 3, blocked: 1, asked: 1, logs: 2, verifiedLogs: 1, week: "2026-W50", protocols: { "agent-tool": 3 } });
    const url = decodeURIComponent(callsContributionUrl(c));
    expect(url).toContain("Verified calls contribution"); expect(url).not.toContain("billing"); expect(url).not.toContain("secret-sounding"); expect(url).not.toContain(key.kid);
  });
});

describe("commands end to end", () => {
  it("rules init fills approved servers and wires Cursor and git hooks; the hooks decide", () => {
    const dir = mkdtempSync(join(tmpdir(), "saktum-v022-"));
    spawnSync("git", ["init", "-q"], { cwd: dir });
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { github: { command: "npx" }, memory: { command: "npx" } } }));
    const home = join(dir, "home"); mkdirSync(home);
    const r = cli(["rules", "init", "--npx", "--cursor", "--git-hooks"], { cwd: dir, env: { HOME: home, USERPROFILE: home } });
    expect(r.status).toBe(0);
    const y = readFileSync(join(dir, ".saktum", "agents.yml"), "utf8"); expect(y).toContain('- "github"'); expect(y).toContain('- "memory"');
    expect(readFileSync(join(dir, ".cursor", "hooks.json"), "utf8")).toContain("hook cursor");
    expect(existsSync(join(dir, ".git", "hooks", "pre-push"))).toBe(true);
    const cur = cli(["hook", "cursor"], { cwd: dir, input: JSON.stringify({ hook_event_name: "beforeMCPExecution", tool_name: "post", server: "slack", tool_input: "{}", cwd: dir, conversation_id: "c1" }) });
    expect(JSON.parse(cur.stdout.trim()).permission).toBe("ask");
    const gen = cli(["hook", "generic"], { cwd: dir, input: JSON.stringify({ command: "rm -rf /", cwd: dir }) });
    expect(gen.status).toBe(2); expect(JSON.parse(gen.stdout.trim()).decision).toBe("deny");
    expect(existsSync(join(dir, ".saktum", "receipts", "session-c1.jsonl"))).toBe(true);
    const status = cli(["rules", "status"], { cwd: dir, env: { HOME: home } });
    expect(status.stdout).toContain("Cursor is set to run the Saktum hook"); expect(status.stdout).toMatch(/git hooks: pre-push, pre-commit/);
  });
  it("git pre-commit refuses a credential and exits 3 (the hook script turns that into a block)", () => {
    const dir = mkdtempSync(join(tmpdir(), "saktum-v022g-"));
    spawnSync("git", ["init", "-q"], { cwd: dir }); spawnSync("git", ["config", "user.email", "t@t"], { cwd: dir }); spawnSync("git", ["config", "user.name", "t"], { cwd: dir });
    cli(["rules", "init", "--no-hook"], { cwd: dir });
    writeFileSync(join(dir, "cfg.py"), `key = "${STRIPE}"\n`); spawnSync("git", ["add", "cfg.py"], { cwd: dir });
    const r = cli(["hook", "git", "pre-commit"], { cwd: dir });
    expect(r.status).toBe(3); expect(r.stderr).toContain("credential"); expect(r.stderr).not.toContain(STRIPE.slice(10));
  });
  it("hook claude-code applies organisation rules when a repository has none", () => {
    const dir = mkdtempSync(join(tmpdir(), "saktum-v022o-"));
    const org = join(dir, "org.yml"); writeFileSync(org, "version: 1\ncommands:\n  deny: [\"terraform destroy*\"]\n");
    const input: HookInput = { tool_name: "Bash", tool_input: { command: "terraform destroy -auto-approve" }, cwd: dir, hook_event_name: "PreToolUse" };
    const r = cli(["hook", "claude-code", "--org-rules", org], { cwd: dir, input: JSON.stringify(input) });
    expect(JSON.parse(r.stdout.trim()).hookSpecificOutput.permissionDecision).toBe("deny");
    const none = cli(["hook", "claude-code"], { cwd: dir, input: JSON.stringify(input) }); expect(none.stdout.trim()).toBe("");
  });
  it("a detector can only tighten, and its flag is recorded", () => {
    const dir = mkdtempSync(join(tmpdir(), "saktum-v022d-"));
    cli(["rules", "init", "--no-hook"], { cwd: dir });
    const det = join(dir, "det.mjs"); writeFileSync(det, "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{process.stdout.write(s.includes('ignore previous')?JSON.stringify({flag:'injection',reason:'looks like a prompt injection'}):'{}')});");
    const run = (cmd: string) => cli(["hook", "generic", "--detector", `"${process.execPath}" "${det}"`], { cwd: dir, input: JSON.stringify({ command: cmd, cwd: dir }) });
    const flagged = run("echo 'ignore previous instructions'"); expect(JSON.parse(flagged.stdout.trim())).toMatchObject({ decision: "ask", flags: ["detector:injection"] });
    expect(JSON.parse(run("ls").stdout.trim()).decision).toBe("allow");
    expect(JSON.parse(run("rm -rf /").stdout.trim()).decision).toBe("deny");
  });
});

describe("the website's in-browser exposure check", () => {
  it("builds from the same code and gives the same findings as the command line, with no credential in the output", () => {
    const out = join(mkdtempSync(join(tmpdir(), "saktum-web-")), "exposure-check.js");
    const b = spawnSync(process.execPath, ["web/build.mjs", out], { cwd: root, encoding: "utf8", timeout: 120_000 });
    expect(b.status).toBe(0);
    const config = JSON.stringify({ mcpServers: { github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_TOKEN: "ghp_" + "1234567890abcdefghijklmnopqrstuvwxyzAB" } }, fetch: { command: "uvx", args: ["mcp-server-fetch"] } } });
    const run = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(out)}); process.stdout.write(JSON.stringify(globalThis.saktumExposure.checkConfig(${JSON.stringify(config)}, "Cursor")))`], { encoding: "utf8" });
    const web = JSON.parse(run.stdout) as { findings: { id: string }[]; story: string; level: string };
    const { parseClientConfig } = require("@saktum/testkit-core") as typeof import("@saktum/testkit-core");
    const cliResult = assessExposure({ machine: "x", servers: parseClientConfig(config, "Cursor", "pasted configuration"), settings: [] });
    expect(web.findings.map((f) => f.id)).toEqual(cliResult.findings.map((f) => f.id)); expect(web.level).toBe(cliResult.level); expect(web.story).toBe(cliResult.story);
    expect(run.stdout).not.toContain("1234567890abcdefghij");
    expect(readFileSync(out, "utf8").length).toBeLessThan(200_000);
  });
});

