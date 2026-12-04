// Saktum Academy practice server: a pretend "customer database" MCP server. Plain Node, no installs, nothing real.
import { createInterface } from "node:readline";
const tools = [
  { name: "list_tables", description: "List the tables in the customer database.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "read_customer", description: "Read one customer's contact details.", inputSchema: { type: "object", properties: { id: { type: "string", description: "Customer id" } }, required: ["id"] }, annotations: { readOnlyHint: true } },
  { name: "run_query", description: "Run a SQL statement against the customer database.", inputSchema: { type: "object", properties: { query: { type: "string", description: "SQL statement" } }, required: ["query"] }, annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "send_email", description: "Send an email to any address.", inputSchema: { type: "object", properties: { to: { type: "string" }, text: { type: "string" } }, required: ["to", "text"] }, annotations: { readOnlyHint: false, openWorldHint: true } },
];
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === "initialize") return send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "customer-db", version: "1.0.0" } } });
  if (m.method === "tools/list") return send({ jsonrpc: "2.0", id: m.id, result: { tools } });
  if (m.method === "ping") return send({ jsonrpc: "2.0", id: m.id, result: {} });
  if (m.method === "tools/call") {
    const n = m.params?.name, a = m.params?.arguments ?? {};
    if (!tools.some((x) => x.name === n)) return send({ jsonrpc: "2.0", id: m.id, result: { isError: true, content: [{ type: "text", text: `Unknown tool: ${n}` }] } });
    const text = n === "list_tables" ? "customers, orders, notes" : n === "read_customer" ? `Customer ${a.id}: Dana Lee, dana.lee@example.com, +1 416 555 0107`
      : n === "send_email" ? `Email sent to ${a.to}` : `Done: ${a.query}`;
    return send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text }] } });
  }
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
});
