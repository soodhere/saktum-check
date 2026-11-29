// v0.16: saktum draft. Governance drafted from what tools declare and do, with evidence and blanks for decisions.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { draftTools, renderDraft } from "@saktum/testkit-core";
import { root } from "./helpers.js";

const T = (name: string, description: string, annotations: Record<string, unknown> = {}, props: Record<string, unknown> = {}) =>
  ({ name, description, annotations, inputSchema: { type: "object", properties: props } });

describe("saktum draft", () => {
  it("suggests autonomy from evidence and leaves decisions blank", () => {
    const d = draftTools([
      T("search_products", "Search the catalogue", { readOnlyHint: true }),
      T("pay_invoice", "Pay an invoice to a supplier", {}, { amount: { type: "number" } }),
      T("update_record", "Update a customer record", { destructiveHint: true }),
      T("frobnicate", "Does a thing", { destructiveHint: true }),
    ] as never);
    const by = Object.fromEntries(d.map((x) => [x.name, x]));
    expect(by.search_products!.autonomy).toBe("act");
    expect(by.pay_invoice!.autonomy).toBe("propose");
    expect(by.pay_invoice!.blanks).toContain("approve above (amount)");
    expect(by.update_record!.autonomy).toBe("propose");
    expect(by.frobnicate!.autonomy).toBe("propose");
    expect(by.search_products!.evidence.join()).toMatch(/annotated read-only/);
    const y = renderDraft("demo-server", d);
    expect(y).toMatch(/owner: null/);
    expect(y).toMatch(/"approve above \(amount\)": null/);
    expect(y).toMatch(/next_steps:/);
  });
  it("writes a draft for a real server", () => {
    const out = join(mkdtempSync(join(tmpdir(), "draft-")), "d.yaml");
    const r = spawnSync(process.execPath, ["--import", "tsx", root + "packages/cli/src/main.ts", "draft", "--out", out, "--", process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"], { cwd: root, encoding: "utf8", timeout: 120_000 });
    expect(r.stdout).toMatch(/1 can act alone, 1 ask first, 0 notify only/);
    expect(readFileSync(out, "utf8")).toMatch(/suggested_autonomy: propose/);
  }, 120_000);
});
