// v0.16: receipt conformance for third-party implementations, and the starters' configurations.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chainEntry, conformReceiptLog, signReceipt } from "@saktum/testkit-core";
import { generateSigningKey } from "@saktum/sign";
import { root } from "./helpers.js";

const k = generateSigningKey();
const receipt = (tool: string) => signReceipt({ receiptFormat: "0.1", envelope: { envelopeFormat: "0.1", id: `c-${tool}`, protocol: "mcp", operation: "tools/call", tool, caller: { agent: k.kid }, target: { service: "demo" }, argumentsHash: "sha256:abc", timestamp: new Date().toISOString() }, outcome: "allow", reason: "ok", issuedAt: new Date().toISOString() }, k);

describe("receipt conformance", () => {
  it("passes a well-formed log and pinpoints what a broken one gets wrong", () => {
    const a = chainEntry(undefined, receipt("one"), { status: "ok" } as never), b = chainEntry(a, receipt("two"), { status: "ok" } as never);
    expect(conformReceiptLog([a, b]).ok).toBe(true);
    const tampered = JSON.parse(JSON.stringify(b)); tampered.receipt.reason = "changed";
    const r = conformReceiptLog([a, tampered]);
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => /signed/.test(c.check))!.ok).toBe(false);
    expect(r.checks.find((c) => /hash chain/.test(c.check))!.ok).toBe(false);
  });
  it("checks a file from the command line", () => {
    const f = join(mkdtempSync(join(tmpdir(), "conf-")), "r.jsonl");
    const a = chainEntry(undefined, receipt("one"), { status: "ok" } as never);
    writeFileSync(f, JSON.stringify(a) + "\n");
    const out = spawnSync(process.execPath, ["--import", "tsx", root + "packages/cli/src/main.ts", "receipts", "conform", f], { cwd: root, encoding: "utf8", timeout: 60_000 }).stdout;
    expect(out).toMatch(/Conformant/);
  }, 60_000);
  it("ships valid starter configurations that wrap the server with the proxy", () => {
    for (const f of ["claude-desktop", "cursor-mcp", "vscode-mcp"]) {
      const j = JSON.parse(readFileSync(root + `starters/${f}.json`, "utf8")) as Record<string, Record<string, { args: string[] }>>;
      const srv = Object.values(Object.values(j)[0]!)[0]!;
      expect(srv.args).toContain("proxy"); expect(srv.args).toContain("--enforce");
    }
  });
});
