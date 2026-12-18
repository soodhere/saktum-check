// v0.26: per-tool limits and a one-command pause (AIUC-1 D003.2 and C009.1), and Codex and Gemini CLI in the exposure
// assessment. The hook tests drive the real `saktum hook claude-code` in a temporary repository.
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import {
  parseLimits, limitDecision, recentActions, pauseDecision, parseRepoRules, mergeRules, DEFAULT_RULES_YAML, parseCodexToml, parseClientConfig, exposureLocations,
  type HookInput, type ReceiptLogEntry
} from "@saktum/testkit-core";
import { root } from "./helpers.js";

const self = ["--import", pathToFileURL(root + "node_modules/tsx/dist/loader.mjs").href, root + "packages/cli/src/main.ts"];
const cli = (args: string[], o: { cwd: string; input?: string }) => spawnSync(process.execPath, [...self, ...args],
  { cwd: o.cwd, input: o.input, encoding: "utf8", env: { ...process.env, SAKTUM_CACHE_DIR: join(tmpdir(), "v26c"), SAKTUM_HOME: join(o.cwd, ".home") } });
const entry = (tool: string, at: string, outcome = "allow", session = "s1"): ReceiptLogEntry =>
  ({ seq: 0, prevHash: "", entryHash: "", result: { status: outcome === "deny" ? "blocked" : "ok" }, receipt: { outcome, envelope: { operation: "PreToolUse", tool, timestamp: at, context: { session } } } }) as unknown as ReceiptLogEntry;

describe("limits", () => {
  it("parses a limits list, and says what is wrong with a bad one", () => {
    expect(parseLimits([{ tool: "Bash", per_minute: 3 }, { tool: "mcp__*", per_session: 2, over: "deny" }])).toEqual([{ tool: "Bash", perMinute: 3, over: "ask" }, { tool: "mcp__*", perSession: 2, over: "deny" }]);
    expect(() => parseLimits([{ tool: "Bash" }])).toThrow(/per_session, per_minute/);
    expect(() => parseLimits([{ tool: "Bash", per_minute: 0 }])).toThrow(/whole number/);
    expect(() => parseLimits({ tool: "Bash" })).toThrow(/must be a list/);
    expect(parseRepoRules(DEFAULT_RULES_YAML).limits).toEqual([]);
    const org = parseRepoRules("version: 1\nlimits:\n  - { tool: Bash, per_session: 5 }\n"), repo = parseRepoRules("version: 1\nlimits:\n  - { tool: Write, per_minute: 2 }\n");
    expect(mergeRules(org, repo).limits.map((l) => l.tool)).toEqual(["Bash", "Write"]); // both apply
  });
  it("counts this session's earlier actions that ran, per session and per minute; denied ones do not count", () => {
    const now = Date.parse("2026-12-14T12:00:30Z");
    const log = [entry("Bash", "2026-12-14T11:00:00Z"), entry("Bash", "2026-12-14T12:00:00Z"), entry("Bash", "2026-12-14T12:00:10Z", "deny"), entry("Bash", "2026-12-14T12:00:20Z", "allow", "other"), entry("Read", "2026-12-14T12:00:25Z")];
    const recent = recentActions(log, "s1");
    expect(recent.map((r) => r.tool)).toEqual(["Bash", "Bash", "Read"]);
    expect(limitDecision("Bash", recent, parseLimits([{ tool: "Bash", per_session: 2 }]), now)).toMatchObject({ decision: "ask", rule: "limits.per_session" });
    expect(limitDecision("Bash", recent, parseLimits([{ tool: "Bash", per_session: 3 }]), now).decision).toBe("none");
    expect(limitDecision("Bash", recent, parseLimits([{ tool: "Bash", per_minute: 1, over: "deny" }]), now)).toMatchObject({ decision: "deny", rule: "limits.per_minute" });
    expect(limitDecision("Write", recent, parseLimits([{ tool: "Bash", per_minute: 1 }]), now).decision).toBe("none");
    expect(limitDecision("mcp__github__create_issue", [{ tool: "mcp__slack__send", at: now }], parseLimits([{ tool: "mcp__*", per_session: 1 }]), now).decision).toBe("ask");
  });
});

describe("pause", () => {
  it("a pause decides ask or deny; anything else in the file is ignored", () => {
    expect(pauseDecision({ pause: "0.1", mode: "deny", at: "2026-12-14T12:00:00Z", by: "Nitin", reason: "incident" })).toMatchObject({ decision: "deny", rule: "pause" });
    expect(pauseDecision({ pause: "0.1", mode: "ask", at: "x", by: "y" }).reason).toContain("saktum pilot resume");
    for (const bad of [undefined, {}, { pause: "0.1", mode: "allow" }, "paused"]) expect(pauseDecision(bad).decision).toBe("none");
  });
  it("pilot pause stops every agent action through the real hook, also in observe mode; resume ends it", () => {
    const dir = mkdtempSync(join(tmpdir(), "saktum-v026p-"));
    spawnSync("git", ["init", "-q"], { cwd: dir });
    cli(["rules", "init", "--no-hook"], { cwd: dir });
    const rules = join(dir, ".saktum", "agents.yml"); writeFileSync(rules, readFileSync(rules, "utf8").replace("mode: enforce", "mode: observe"));
    const input: HookInput = { tool_name: "Bash", tool_input: { command: "ls" }, cwd: dir, hook_event_name: "PreToolUse", session_id: "p1" };
    const hook = () => cli(["hook", "claude-code"], { cwd: dir, input: JSON.stringify(input) }).stdout.trim();
    expect(hook()).toBe(""); // allowed: no output
    const p = cli(["pilot", "pause", "--deny", "--reason", "incident review"], { cwd: dir });
    expect(p.stdout).toContain("Paused"); expect(existsSync(join(dir, ".saktum", "pause.json"))).toBe(true);
    const out = JSON.parse(hook()).hookSpecificOutput; expect(out.permissionDecision).toBe("deny"); expect(out.permissionDecisionReason).toContain("incident review");
    expect(cli(["pilot", "resume"], { cwd: dir }).stdout).toContain("Resumed");
    expect(hook()).toBe("");
  }, 60_000);
  it("a per-session limit asks once it is reached, through the real hook and its receipts", () => {
    const dir = mkdtempSync(join(tmpdir(), "saktum-v026l-"));
    spawnSync("git", ["init", "-q"], { cwd: dir });
    cli(["rules", "init", "--no-hook"], { cwd: dir });
    const rules = join(dir, ".saktum", "agents.yml"); writeFileSync(rules, readFileSync(rules, "utf8").replace("limits: []", "limits:\n  - { tool: Bash, per_session: 2 }"));
    const input: HookInput = { tool_name: "Bash", tool_input: { command: "ls" }, cwd: dir, hook_event_name: "PreToolUse", session_id: "l1" };
    const hook = () => cli(["hook", "claude-code"], { cwd: dir, input: JSON.stringify(input) }).stdout.trim();
    expect(hook()).toBe(""); expect(hook()).toBe("");
    const third = JSON.parse(hook()).hookSpecificOutput; expect(third.permissionDecision).toBe("ask"); expect(third.permissionDecisionReason).toContain("per agent session");
    input.session_id = "l2"; expect(hook()).toBe(""); // a new session starts again
  }, 60_000);
});

describe("exposure: Codex and Gemini CLI", () => {
  it("reads Codex's TOML: inline and table env, multi-line args, quoted names, disabled servers; ignores the rest", () => {
    const toml = `model = "gpt-5-codex"\n[mcp_servers.github]\ncommand = "npx"\nargs = ["-y", "@modelcontextprotocol/server-github"]\nenv = { GITHUB_TOKEN = "ghp_x" }\n\n[mcp_servers.pg]\ncommand = "docker"\nargs = [\n  "run", "-i",\n  "mcp/postgres", # image\n]\nenabled = false\n[mcp_servers.pg.env]\nDATABASE_URL = "postgres://u:p@db/app"\n[mcp_servers."docs-search"]\nurl = "https://mcp.example.invalid/mcp"\n[profiles.x]\ncommand = "not a server"\n`;
    const s = parseCodexToml(toml, "Codex", "config.toml");
    expect(s.map((x) => x.name)).toEqual(["github", "pg", "docs-search"]);
    expect(s[0]).toMatchObject({ command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_TOKEN: "ghp_x" }, disabled: false });
    expect(s[1]).toMatchObject({ args: ["run", "-i", "mcp/postgres"], env: { DATABASE_URL: "postgres://u:p@db/app" }, disabled: true });
    expect(s[2]).toMatchObject({ url: "https://mcp.example.invalid/mcp" });
    expect(parseCodexToml("not toml at all [[[", "Codex", "x")).toEqual([]);
  });
  it("reads Gemini CLI's mcpServers, including httpUrl, and knows where both clients keep their settings", () => {
    const s = parseClientConfig(JSON.stringify({ theme: "x", mcpServers: { fs: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "/"] }, remote: { httpUrl: "https://mcp.example.invalid" } } }), "Gemini CLI", "settings.json");
    expect(s.map((x) => [x.name, x.url ?? x.command])).toEqual([["fs", "npx"], ["remote", "https://mcp.example.invalid"]]);
    const l = exposureLocations("/h", "/w", "linux").mcp.map((x) => `${x.client}=${x.file}`);
    expect(l).toEqual(expect.arrayContaining(["Gemini CLI=/h/.gemini/settings.json", "Codex=/h/.codex/config.toml", "Codex (project)=/w/.codex/config.toml"]));
  });
});
