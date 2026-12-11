// v0.24 performance budgets. Each is about 3 to 5 times what a laptop measures, so a slow CI machine passes and a real
// regression (an O(n) step creeping back in, a heavy import on the hook path) fails. Measured on 8 Dec 2026:
// verify 10,000 receipts ~1.7 s; refresh after one new receipt at 50,000 ~0.3 s; append to a 51 MB log ~1 ms; hook ~59 ms.
import { describe, expect, it } from "vitest";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { signReceipt, chainEntry, argumentsHash, parseReceiptLog, verifyReceiptChain, DEFAULT_RULES_YAML, parseRepoRules, decideToolUse, type ReceiptLogEntry } from "@saktum/testkit-core";
import { generateSigningKey } from "@saktum/sign";
import { readVerifiedLog, clearLogCache, logCacheStats } from "../packages/cli/src/logcache.js";
import { appendReceiptLocked, lastLogEntry, parseRulesCached } from "../packages/cli/src/hooks.js";
import { root } from "./helpers.js";

const key = generateSigningKey();
function makeLog(n: number): { file: string; last: ReceiptLogEntry; next: (i: number) => ReceiptLogEntry } {
  const dir = mkdtempSync(join(tmpdir(), "perf-")); const file = join(dir, "log.jsonl");
  const rec = (i: number) => signReceipt({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: "r" + i, protocol: "agent-tool", operation: "PreToolUse", tool: "Bash", caller: { agent: key.kid }, target: { service: "claude-code" }, argumentsHash: argumentsHash({ i }), timestamp: "2026-12-08T10:00:00Z" }, outcome: "allow", reason: "x", issuedAt: "2026-12-08T10:00:00Z" }, key);
  let prev: ReceiptLogEntry | undefined; const lines: string[] = [];
  for (let i = 0; i < n; i++) { prev = chainEntry(prev, rec(i), { status: "ok" }); lines.push(JSON.stringify(prev)); }
  writeFileSync(file, lines.join("\n") + "\n");
  let tip = prev!;
  return { file, last: tip, next: (i) => (tip = chainEntry(tip, rec(i), { status: "ok" })) };
}
const ms = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };

describe("performance budgets", () => {
  it("decides a coding-agent action in process with a p99 under 2 ms (published: about 0.03 ms median)", () => {
    const rules = parseRepoRules(DEFAULT_RULES_YAML);
    const inputs = [{ tool_name: "Bash", tool_input: { command: "git push --force origin main" } }, { tool_name: "Bash", tool_input: { command: "npm test" } },
      { tool_name: "Edit", tool_input: { file_path: ".github/workflows/ci.yml" } }, { tool_name: "Read", tool_input: { file_path: ".env" } }];
    const t: number[] = [];
    for (let i = 0; i < 6000; i++) { const s = process.hrtime.bigint(); decideToolUse({ ...inputs[i % 4]!, hook_event_name: "PreToolUse", cwd: "/repo" } as never, rules, "/repo"); if (i >= 1000) t.push(Number(process.hrtime.bigint() - s) / 1e6); }
    t.sort((a, b) => a - b);
    expect(t[Math.floor(0.99 * (t.length - 1))]!).toBeLessThan(2);
  });
  it("verifies 10,000 receipts in under 8 s, and a refresh after one new receipt in under 0.5 s", () => {
    const { file, next } = makeLog(10_000); clearLogCache();
    const full = ms(() => expect(readVerifiedLog(file).verifiedOk).toBe(true));
    expect(full).toBeLessThan(8_000);
    appendFileSync(file, JSON.stringify(next(10_000)) + "\n");
    const before = { ...logCacheStats };
    const inc = ms(() => { const r = readVerifiedLog(file); expect(r.verifiedOk).toBe(true); expect(r.entries).toHaveLength(10_001); });
    expect(logCacheStats.incremental).toBe(before.incremental + 1);
    expect(inc).toBeLessThan(500);
  }, 60_000);
  it("an edit to an already-verified receipt is still caught, even when the file keeps its size", () => {
    const { file } = makeLog(200); clearLogCache();
    expect(readVerifiedLog(file).verifiedOk).toBe(true);
    const text = readFileSync(file, "utf8"); const i = text.indexOf('"reason":"x"');
    writeFileSync(file, text.slice(0, i) + '"reason":"y"' + text.slice(i + 12));          // same length
    const r = readVerifiedLog(file);
    expect(r.verifiedOk).toBe(false); expect(r.errors.join(" ")).toMatch(/contents changed|signature not valid/);
  });
  it("a part-written last line is not taken as a receipt", () => {
    const { file, next } = makeLog(50); clearLogCache();
    appendFileSync(file, JSON.stringify(next(50)).slice(0, 40));
    const r = readVerifiedLog(file); expect(r.verifiedOk).toBe(true); expect(r.entries).toHaveLength(50);
  });
  it("appending to a 10,000-receipt log reads only its end (under 30 ms each) and keeps the chain intact", () => {
    const { file, next } = makeLog(10_000);
    let i = 10_000; const t = ms(() => { for (let k = 0; k < 20; k++) appendReceiptLocked(file, (p) => { expect(p?.seq).toBe(i); i++; return next(i - 1); }); });
    expect(t / 20).toBeLessThan(30);
    expect(lastLogEntry(file)?.seq).toBe(10_020);
    expect(verifyReceiptChain(parseReceiptLog(readFileSync(file, "utf8"))).ok).toBe(true);
  }, 60_000);
  it("parsed rules are reused only for exactly the same text", () => {
    process.env.SAKTUM_CACHE_DIR = mkdtempSync(join(tmpdir(), "rc-"));
    try {
      const a = parseRulesCached(DEFAULT_RULES_YAML);
      expect(ms(() => parseRulesCached(DEFAULT_RULES_YAML))).toBeLessThan(20);
      expect(parseRulesCached(DEFAULT_RULES_YAML)).toEqual(a);
      const b = parseRulesCached(DEFAULT_RULES_YAML.replace("mode: enforce", "mode: observe"));
      expect(b.mode).toBe("observe"); expect(a.mode).toBe("enforce");
    } finally { delete process.env.SAKTUM_CACHE_DIR; }
  });
  const launcher = join(root, "dist-bundle", "saktum-launcher.mjs");
  it.skipIf(!existsSync(launcher) || process.platform === "win32")("the hook through the npm launcher answers in under 200 ms (median of 7)", () => {
    const dir = mkdtempSync(join(tmpdir(), "hk-")); writeFileSync(join(dir, "x"), ""); spawnSync("git", ["init", "-q"], { cwd: dir });
    const env = { ...process.env, SAKTUM_HOOK_KEY: join(dir, "k.json"), SAKTUM_CACHE_DIR: join(dir, "cache"), HOME: dir };
    spawnSync(process.execPath, [join(root, "dist-bundle", "saktum.mjs"), "rules", "init", "--installed"], { cwd: dir, env });
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push --force origin main" }, cwd: dir, hook_event_name: "PreToolUse", session_id: "p" });
    const times: number[] = []; let out = "";
    for (let k = 0; k < 8; k++) { const t = performance.now(); const r = spawnSync(process.execPath, [launcher, "hook", "claude-code"], { cwd: dir, env, input, encoding: "utf8" }); times.push(performance.now() - t); out = r.stdout; }
    expect(out).toContain('"permissionDecision":"deny"');
    times.shift(); times.sort((x, y) => x - y);
    expect(times.at(3)!).toBeLessThan(200);
  }, 60_000);
});
