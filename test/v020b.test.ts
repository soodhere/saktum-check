// v0.20.1: fixes found by running the Saktum Academy course end to end.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMandate, describeAction, recordPending } from "@saktum/testkit-core";
import { generateSigningKey, loadOrCreateKey } from "@saktum/sign";
import { root } from "./helpers.js";

const self = ["--import", "tsx", root + "packages/cli/src/main.ts"];
const cli = (args: string[], cwd = root) => spawnSync(process.execPath, [...self, ...args], { cwd, encoding: "utf8", timeout: 120_000 });
const fixture = [process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];

describe("agent create writes mandates its own validator accepts", () => {
  it("accepts two-person approval, model and prompt bindings from the command line", () => {
    const dir = mkdtempSync(join(tmpdir(), "acq-")); const cfo = generateSigningKey();
    writeFileSync(join(dir, "prompt.txt"), "Be careful.");
    const r = cli(["agent", "create", "--name", "pay", "--allow-tool", "run_query", "--autonomy", "propose", "--quorum", cfo.kid, "--quorum-min", "2",
      "--model", "anthropic/claude", "--prompt-file", join(dir, "prompt.txt"), "--expires", "2099-01-01", "--key", join(dir, "o.json"), "--agent-key", join(dir, "a.json"), "--out", join(dir, "m.json")]);
    expect(r.stdout + r.stderr).not.toMatch(/not valid/);
    const m = JSON.parse(readFileSync(join(dir, "m.json"), "utf8"));
    expect(m.quorum).toEqual({ approvers: [cfo.kid], min: 2 }); expect(m.model.model_id).toBe("claude"); expect(m.promptHash).toMatch(/^sha256:/);
    const bad = cli(["agent", "create", "--name", "x", "--quorum", "not-a-did", "--expires", "2099-01-01", "--key", join(dir, "o.json"), "--agent-key", join(dir, "b.json"), "--out", join(dir, "bad.json")]);
    expect(bad.stdout + bad.stderr).toMatch(/not valid/);
  });
});

describe("approving by request id", () => {
  it("lists the exact action, refuses ids that are not pending, and approves real ones", () => {
    const dir = mkdtempSync(join(tmpdir(), "apv-")), o = loadOrCreateKey(join(dir, "o.json"));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: generateSigningKey().kid, agentName: "bot", destructive: false, expires: "2099-01-01" }, o)));
    recordPending(join(dir, "ap.json"), { id: "apr_1234abcd", tool: "run_query", reason: "propose mandate: ask your user to approve run_query before it runs [approval request apr_1234abcd]", agent: "bot", action: describeAction("run_query", { query: "DROP TABLE customers" }) });
    const list = cli(["approvals", "list", "--approvals", join(dir, "ap.json")]).stdout;
    expect(list).toMatch(/apr_1234abcd {2}bot {2}run_query\(query: "DROP TABLE customers"\)/); expect(list).toMatch(/It changes data, so it needs your approval/);
    const bad = cli(["agent", "approve", "apr_typo0000", "--mandate", join(dir, "m.json"), "--key", join(dir, "o.json"), "--approvals", join(dir, "ap.json")]);
    expect(bad.status).toBe(1); expect(bad.stdout).toMatch(/No pending request apr_typo0000/);
    expect(cli(["agent", "approve", "apr_typo0000", "--force", "--mandate", join(dir, "m.json"), "--key", join(dir, "o.json"), "--approvals", join(dir, "ap.json")]).stdout).toMatch(/Approved apr_typo0000/);
    expect(cli(["agent", "approve", "apr_1234abcd", "--mandate", join(dir, "m.json"), "--key", join(dir, "o.json"), "--approvals", join(dir, "ap.json")]).stdout).toMatch(/Approved apr_1234abcd/);
  });
});

describe("gateway knows tool annotations without a client listing tools", () => {
  it("treats a read-only tool as a read even when the first request is a tool call", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gwr-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "r", destructive: false, expires: "2099-01-01", autonomy: "propose" } as never, o)));
    const cfg = join(dir, "gateway.json"); writeFileSync(cfg, JSON.stringify({ servers: { w: { command: fixture[0], args: fixture.slice(1) } }, agents: [] }));
    const { addGatewayAgent, startGateway } = await import("../packages/cli/src/gateway.js");
    const tok = addGatewayAgent(cfg, { name: "r", mandate: "m.json", agentKey: "a.json" });
    const srv = await startGateway(cfg, { port: 0, launcher: self });
    try {
      const call = async (name: string, args: Record<string, unknown>) => JSON.stringify(await (await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/mcp/w`, { method: "POST", headers: { authorization: `Bearer ${tok}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json());
      expect(await call("get_forecast", { city: "Toronto" })).not.toMatch(/Blocked/);
      expect(await call("save_note", { text: "x" })).toMatch(/approval-needed/);
    } finally { srv.close(); await new Promise((r) => setTimeout(r, 300)); }
  }, 120_000);
});

describe("two-person approval from the command line", () => {
  it("keeps a request listed after the first approval, and lets the second person approve it", () => {
    const dir = mkdtempSync(join(tmpdir(), "q2-")), o = loadOrCreateKey(join(dir, "o.json")), cfo = loadOrCreateKey(join(dir, "cfo.json"));
    writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: generateSigningKey().kid, agentName: "pay", destructive: true, expires: "2099-01-01", quorum: { approvers: [cfo.kid], min: 2 } }, o)));
    recordPending(join(dir, "ap.json"), { id: "apr_aaaa1111", tool: "run_query", reason: "x", agent: "pay" });
    const approve = (key: string) => cli(["agent", "approve", "apr_aaaa1111", "--mandate", join(dir, "m.json"), "--key", join(dir, key), "--approvals", join(dir, "ap.json")]);
    expect(approve("o.json").stdout).toMatch(/Approved/);
    expect(cli(["approvals", "list", "--approvals", join(dir, "ap.json"), "--mandate", join(dir, "m.json")]).stdout).toMatch(/apr_aaaa1111[\s\S]*approved so far by/);
    expect(cli(["approvals", "list", "--approvals", join(dir, "ap.json")]).stdout).toMatch(/0 waiting/);
    expect(approve("cfo.json").stdout).toMatch(/Approved/);
    expect(cli(["approvals", "list", "--approvals", join(dir, "ap.json"), "--mandate", join(dir, "m.json")]).stdout).toMatch(/0 waiting/);
  });
});

