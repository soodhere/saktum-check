// v0.27 commands end to end: a publisher's check, an independent reproduction, assurance from a ledger, invitations,
// findings, the network demo, two-company receipts, usage checks, dispute packs and trust centres.
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { root } from "./helpers.js";

const self = ["--import", pathToFileURL(root + "node_modules/tsx/dist/loader.mjs").href, root + "packages/cli/src/main.ts"];
const cli = (args: string[], cwd: string) => spawnSync(process.execPath, [...self, ...args], { cwd, encoding: "utf8", env: { ...process.env, SAKTUM_CACHE_DIR: join(tmpdir(), "v27c"), SAKTUM_HOME: join(cwd, ".home") } });
const server = ["--", process.execPath, ...self, "demo-server", "--story", "support"];

describe("v0.27 trust network commands", () => {
  it("check, reproduce by someone else, record it, and read assurance from the ledger", () => {
    const d = mkdtempSync(join(tmpdir(), "v27-"));
    expect(cli(["check", "--key", "pub-key.json", "--out", "pub.json", "--fail-on", "critical", ...server], d).status).toBe(0);
    const same = cli(["reproduce", "pub.json", "--key", "pub-key.json", ...server], d);
    expect(same.stdout).toMatch(/someone other than the original's signer/); expect(same.status).toBe(2);
    const r = cli(["reproduce", "pub.json", "--key", "ana-key.json", "--out", "rep.json", ...server], d);
    expect(r.stdout).toMatch(/\u2713 Reproduced: (\d+) of \1 scored checks agree, 0 differ/); expect(r.status).toBe(0);
    expect(cli(["statement", "verify", "rep.json"], d).stdout).toMatch(/Valid reproduction/);
    writeFileSync(join(d, "l.jsonl"), "");
    expect(cli(["assurance", "pub.json", "--ledger", "l.jsonl"], d).stdout).toMatch(/Assurance\s+L1 Self-tested/);
    expect(cli(["ledger", "append", "rep.json", "--ledger", "l.jsonl"], d).stdout).toMatch(/Recorded entry #1/);
    expect(cli(["assurance", "pub.json", "--ledger", "l.jsonl"], d).stdout).toMatch(/Assurance\s+L2 Independently reproduced/);
    expect(cli(["ledger", "verify", "l.jsonl"], d).status).toBe(0);
    expect(cli(["tester", "profile", "--key", "ana-key.json", "--ledger", "l.jsonl"], d).stdout).toMatch(/New \(10 points\)[\s\S]*reproductions 1 \(1 confirmed\)/);
    const act = cli(["reproduce", "pub.json", "--key", "ana-key.json", "--active", ...server], d);
    expect(act.stdout).toMatch(/invitation from the owner/); expect(act.status).toBe(2);
  }, 120_000);
  it("invitations, programmes and findings", () => {
    const d = mkdtempSync(join(tmpdir(), "v27f-"));
    expect(cli(["invite", "create", "--server", "refundpro", "--target", "https://sandbox.example/mcp", "--until", "2099-01-01", "--active", "--key", "pub.json", "--out", "inv.json"], d).stdout).toMatch(/TEMPLATE: review it with your lawyer/);
    expect(cli(["invite", "verify", "inv.json"], d).stdout).toMatch(/Valid invitation/);
    expect(cli(["programme", "create", "--invitation", "inv.json", "--reward", "critical=$1,500", "--key", "pub.json", "--out", "prg.json"], d).stdout).toMatch(/paid by you outside Saktum[\s\S]*never changes the grade/);
    expect(cli(["programme", "create", "--invitation", "inv.json", "--key", "someone-else.json", "--out", "x.json"], d).status).not.toBe(0);
    cli(["finding", "new", "--title", "Split refunds", "--severity", "critical", "--description", "d", "--step", "s1", "--out", "f.json"], d);
    expect(JSON.parse(readFileSync(join(d, "f.json"), "utf8")).salt).toMatch(/^[0-9a-f]{32}$/);
    expect(cli(["finding", "commit", "f.json", "--server", "refundpro", "--key", "ana.json", "--out", "c.json"], d).stdout).toMatch(/committed \(critical\)/);
    writeFileSync(join(d, "l.jsonl"), "");
    for (const f of ["prg.json", "c.json"]) expect(cli(["ledger", "append", f, "--ledger", "l.jsonl"], d).status).toBe(0);
    cli(["finding", "respond", "--commit", "c.json", "--decision", "acknowledged", "--fix-by", "2099-01-01", "--key", "pub.json", "--out", "resp.json"], d);
    cli(["ledger", "append", "resp.json", "--ledger", "l.jsonl"], d);
    const id = JSON.parse(readFileSync(join(d, "c.json"), "utf8")).id as string;
    expect(cli(["finding", "status", id, "--ledger", "l.jsonl"], d).stdout).toMatch(/confirmed \(critical\)[\s\S]*private/);
    cli(["finding", "reveal", "f.json", "--commit", "c.json", "--key", "ana.json", "--out", "rev.json"], d);
    cli(["ledger", "append", "rev.json", "--ledger", "l.jsonl"], d);
    expect(cli(["finding", "status", id, "--ledger", "l.jsonl"], d).stdout).toMatch(/published/);
    expect(cli(["panel", "draw", "--commit", "c.json", "--owner", "did:key:zOwner", "--ledger", "l.jsonl"], d).stdout).toMatch(/0 eligible reviewers/);
  }, 120_000);
  it("the network demo, then two-company receipts, usage checks, a dispute pack and a trust centre from its files", () => {
    const d = mkdtempSync(join(tmpdir(), "v27n-"));
    const run = cli(["demo", "--story", "network", "--out", "net"], d);
    expect(run.status).toBe(0);
    for (const s of ["reproduced: 12 of 12", "L2 Independently reproduced", "priority goes to Ana", "4 valid, 1 invalid \u2192 valid", "L3 Accredited review", "Ana: Contributor", "4 calls match on both sides (4 signed by both companies)", "the hash chain verified", "never held or moved money"]) expect(run.stdout).toContain(s);
    const n = (p: string) => join("net", p);
    expect(cli(["receipts", "compare", n("northwind/receipts.jsonl"), n("acme/receipts-cosigned.jsonl")], d).stdout).toMatch(/4 calls match \(4 signed by both companies\) \u00b7 0 differ/);
    expect(cli(["usage", "check", n("acme/usage-statement.json"), "--receipts", n("northwind/receipts.jsonl"), "--agreement", n("shared/agreement.json")], d).stdout).toMatch(/matches your receipts: 7 credits/);
    const pack = cli(["dispute", "pack", "--claim", "Billed for a blocked refund", "--raised-by", "Northwind", "--mine", n("northwind/receipts.jsonl"), "--theirs", n("acme/receipts-cosigned.jsonl"), "--agreement", n("shared/agreement.json"), "--statement", n("acme/usage-statement.json"), "--key", n("keys/northwind.json"), "--out", "dp"], d);
    expect(pack.stdout).toMatch(/matches the receipts \(7 credits\)/);
    expect(cli(["verify-pack", "dp"], d).stdout).toMatch(/intact/);
    writeFileSync(join(d, "dp", "evidence", "receipts.jsonl"), "tampered\n");
    expect(cli(["verify-pack", "dp"], d).stdout).toMatch(/NOT intact/);
    const tc = cli(["trust-centre", "--org", "Acme Payments", "--result", n("acme/refundpro-result.json"), "--ledger", n("ledger.jsonl"), "--agreement", n("shared/agreement.json"), "--key", n("keys/acme-payments.json"), "--out", "tc"], d);
    expect(tc.stdout).toMatch(/demo-support A \u00b7 L2/);
    expect(readFileSync(join(d, "tc", "index.html"), "utf8")).toMatch(/Who checked it besides us/);
    expect(cli(["verify-pack", "tc"], d).stdout).toMatch(/intact/);
    expect(existsSync(join(d, "net", "acme", "trust-centre", "index.html"))).toBe(true);
    const tampered = JSON.parse(readFileSync(join(d, n("acme/usage-statement.json")), "utf8")); tampered.totalTokens = 99; writeFileSync(join(d, "bad.json"), JSON.stringify(tampered));
    expect(cli(["usage", "check", "bad.json", "--receipts", n("northwind/receipts.jsonl")], d).stdout).toMatch(/signature is not valid/);
  }, 300_000);
});
