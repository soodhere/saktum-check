// v0.27 policy map: Canada, US state and South Korea crosswalks; plain labels on agent-made commits.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crosswalk, agentCoauthor, agentName, agentDisclosure, checkCommits, DISCLAIMER, compileContract } from "@saktum/testkit-core";

const root = new URL("../", import.meta.url).pathname;
const valid = (doc: unknown) => { const v = compileContract("agent-disclosure.schema.json"); expect(v(doc), JSON.stringify(v.errors)).toBe(true); };

describe("v0.27 policy map", () => {
  it("adds dated Canada, US-state and South Korea crosswalks that claim evidence, never compliance", () => {
    const ids = crosswalk("all").map((f) => f.id);
    for (const id of ["osfi-e23", "us-states", "korea-ai-basic"]) expect(ids).toContain(id);
    const osfi = crosswalk("osfi-e23")[0]!;
    expect(osfi.note).toContain("1 May 2027"); expect(osfi.note).toContain("B-10");
    expect(osfi.items.map((i) => i.ref)).toContain("Independent review");
    const us = crosswalk("us-states")[0]!;
    expect(us.note).toContain("SB 26-189"); expect(us.note).toContain("checked 21 Dec 2026".replace("checked", "Checked"));
    expect(us.items.filter((i) => i.coverage === "covered")).toHaveLength(0); // consumer-facing duties are the business's own
    expect(crosswalk("eu-ai-act")[0]!.note).toContain("2 December 2027");
    const all = JSON.stringify(crosswalk("all"));
    expect(all).not.toMatch(/\bcompliant\b|ensures compliance|guarantee/i);
    expect(DISCLAIMER).toMatch(/does not establish compliance/);
  });
  it("the review pack adds OSFI E-23 rows, with independent review only when a ledger shows it", async () => {
    const { frameworkMap } = await import("@saktum/testkit-core");
    const r = { target: { toolCount: 2 }, findings: [], capabilities: { capabilities: [], lethalTrifecta: false } } as never;
    const rows = frameworkMap(r).filter((x) => x.framework.startsWith("OSFI E-23"));
    expect(rows.map((x) => x.ref)).toEqual(["Inventory", "Risk rating", "Independent review", "Monitoring", "Third parties (B-10)"]);
    expect(rows.find((x) => x.ref === "Independent review")!.state).toBe("vendor");
    expect(frameworkMap(r, { assurance: "L2 (independently reproduced)" }).find((x) => x.ref === "Independent review")!.evidence).toContain("L2");
  });
  it("labels agent-made commits and writes a plain disclosure for a release", () => {
    expect(agentCoauthor("x\n\nMade-with-agent: Claude Code\n")).toBe("Claude Code");
    expect(agentName("Claude <noreply@anthropic.com>")).toBe("Claude");
    const rep = checkCommits([
      { sha: "a".repeat(40), message: "one\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n", patchId: "p", merge: false },
      { sha: "b".repeat(40), message: "two\n\nMade-with-agent: Cursor\n", patchId: "q", merge: false },
      { sha: "c".repeat(40), message: "human\n", patchId: "r", merge: false },
      { sha: "d".repeat(40), message: "Merge", patchId: "", merge: true }], { range: "v1..v2" });
    const d = agentDisclosure(rep);
    expect(d).toMatchObject({ commits: 3, agentCommits: 2, withReceipts: 0, byAgent: { Claude: 1, Cursor: 1 } });
    valid(d); expect(d.text).toContain("2 of 3 commits"); expect(d.text).toContain("npx saktum commits check v1..v2");
    expect(agentDisclosure(checkCommits([{ sha: "c".repeat(40), message: "human\n", patchId: "r", merge: false }], { range: "r" })).text).toContain("None of the 1 commits");
  });
  it("the commit-msg hook adds Made-with-agent once, and commits label reads it back", () => {
    if (process.platform === "win32" || !existsSync(`${root}packages/cli/dist/main.js`)) return;
    const dir = mkdtempSync(join(tmpdir(), "lbl-")); const bin = join(dir, "bin"); mkdirSync(bin);
    writeFileSync(join(bin, "saktum"), `#!/bin/sh\nexec "${process.execPath}" "${root}packages/cli/dist/main.js" "$@"\n`, { mode: 0o755 });
    const { CLAUDECODE: _c, ...base } = process.env;
    const env = { ...base, PATH: `${bin}:${process.env.PATH}`, SAKTUM_HOOK_KEY: join(dir, "k.json"), HOME: dir, SAKTUM_CACHE_DIR: join(dir, "c"), GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: "a@b.c", GIT_COMMITTER_NAME: "A", GIT_COMMITTER_EMAIL: "a@b.c" };
    const repo = join(dir, "r"); mkdirSync(repo);
    const sh = (cmd: string, extra: Record<string, string> = {}) => spawnSync("sh", ["-c", cmd], { cwd: repo, env: { ...env, ...extra }, encoding: "utf8" });
    sh("git init -q -b main && saktum rules init --installed --git-hooks >/dev/null && echo a > a && git add -A && git commit -qm base && git checkout -q -b feat");
    sh(`echo b > b && git add b && git commit -qm "agent" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`);
    sh(`echo c > c && git add c && git commit -qm "in claude code"`, { CLAUDECODE: "1" });
    sh(`echo d > d && git add d && git commit -qm "human"`);
    const log = sh("git log --format=%B%x00 main..feat").stdout.split("\0").map((s) => s.trim()).filter(Boolean);
    expect(log[0]).not.toMatch(/Made-with-agent/); // human
    expect(log[1]).toMatch(/^Made-with-agent: Claude Code$/m);
    expect(log[2]!.match(/Made-with-agent: Claude$/gm)).toHaveLength(1);
    const out = join(dir, "AI.md");
    const r = sh(`saktum commits label main..feat --out ${out}`);
    expect(r.status).toBe(0);
    expect(readFileSync(out, "utf8")).toContain("2 of 3 commits in this range were made with AI coding agents");
    expect(readFileSync(out, "utf8")).toContain("2 of them carry a signed Saktum receipt");
  }, 120_000);
});
