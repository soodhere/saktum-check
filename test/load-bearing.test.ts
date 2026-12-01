// v0.18: every decision code the proxy or core can emit must be exercised by at least two tests (load-bearing, with
// margin). Known shortfalls are listed openly and may only shrink: a new code without two tests fails here.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { root } from "./helpers.js";

const KNOWN_BELOW_TWO = new Set(['cluster-limit','error-fail-closed','identity-chain','insufficient-credit','money-not-granted','no-valid-agreement','outside-agreement','tools-changed']);
describe("load-bearing decision codes", () => {
  it("has at least two tests per decision code, apart from the openly listed shortfalls", () => {
    const srcFiles = ["packages/cli/src/proxy.ts", ...readdirSync(root + "packages/testkit-core/src").filter((f) => f.endsWith(".ts")).map((f) => "packages/testkit-core/src/" + f)];
    const src = srcFiles.map((f) => readFileSync(root + f, "utf8")).join("\n");
    const codes = [...new Set([...src.matchAll(/code: "([a-z][a-z-]+)"/g)].map((m) => m[1]!))].filter((c) => c !== "ok");
    const tests = readdirSync(root + "test").filter((f) => f.endsWith(".ts") && f !== "load-bearing.test.ts").map((f) => readFileSync(root + "test/" + f, "utf8")).join("\n");
    const count = (c: string) => tests.split(c).length - 1;
    const unlisted = codes.filter((c) => count(c) < 2 && !KNOWN_BELOW_TWO.has(c));
    expect(unlisted, "decision codes needing a second test").toEqual([]);
    const stale = [...KNOWN_BELOW_TWO].filter((c) => count(c) >= 2);
    expect(stale, "now covered twice: remove from KNOWN_BELOW_TWO").toEqual([]);
    expect(codes.length).toBeGreaterThan(10);
  });
});
