// Regression: on a busy machine a server can exit after doctor's first start-up probe. doctor must still give the precise
// start-up diagnosis (not a generic handshake failure).
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { root } from "./helpers.js";

describe("doctor on a slow machine", () => {
  it("diagnoses a server that exits after the first probe's window", () => {
    const slow = "setTimeout(() => { console.error('Error: missing API key: set ACME_API_KEY'); process.exit(1); }, 5000)";
    const r = spawnSync(process.execPath, ["--import", "tsx", root + "packages/cli/src/main.ts", "doctor", "--", process.execPath, "-e", slow], { cwd: root, encoding: "utf8", timeout: 120_000 });
    expect(r.stdout).toMatch(/exited during start-up \(code 1\)/);
    expect(r.stdout).toMatch(/--env NAME=VALUE/);
    expect(r.stdout).not.toMatch(/starts and stays up/);
  }, 120_000);
});
