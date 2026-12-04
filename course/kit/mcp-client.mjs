// Shared helper: start the MCP server exactly as a client configuration says (so it goes through Saktum once governed).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
export function connectFrom(clientFile, serverName = "customer-db") {
  const entry = JSON.parse(readFileSync(clientFile, "utf8")).mcpServers[serverName];
  const win = process.platform === "win32";
  const q = (a) => (win && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const child = spawn(win ? [entry.command, ...entry.args].map(q).join(" ") : entry.command, win ? [] : entry.args, { shell: win, stdio: ["pipe", "pipe", "ignore"] });
  let buf = "", id = 0; const waiting = new Map();
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } catch {} } });
  const call = (method, params) => new Promise((ok) => { const n = ++id; waiting.set(n, ok); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  return { call, async start() { await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "academy", version: "1.0" } }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n"); await call("tools/list", {}); },
    close() { child.stdin.end(); setTimeout(() => process.exit(0), 300); } };
}
export function show(label, r) {
  const t = r.error ? r.error.message : (r.result?.content ?? []).map((c) => c.text).join(" ");
  const req = t.match(/approval request (apr_[a-f0-9]+)/)?.[1], code = t.match(/Blocked by Saktum \(([a-z-]+)\)/)?.[1];
  const line = req ? `Waiting for a person's approval (request ${req})` : code ? `Refused by Saktum (${code}): ${t.replace(/^.*?\): /, "").split(" [approval")[0].slice(0, 140)}` : t.split("\n")[0].slice(0, 160);
  console.log(`\n${req ? "⏸" : code ? "⛔" : "✓"} ${label}\n   ${line}`);
}
