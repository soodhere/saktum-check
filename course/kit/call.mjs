// Call tools yourself, in one session. Usage:
//   node call.mjs [--client file] <tool> [key=value ...] [+ <tool> [key=value ...]] ...
// Example: node call.mjs --client client-manual.json read_customer id=7 + send_email to=x@example.com "text=hello"
import { connectFrom, show } from "./mcp-client.mjs";
let argv = process.argv.slice(2), client = "client.json";
if (argv[0] === "--client") { client = argv[1]; argv = argv.slice(2); }
const calls = []; let cur = null;
for (const a of argv) { if (a === "+") { cur = null; continue; } if (!cur) { cur = { name: a, arguments: {} }; calls.push(cur); continue; }
  const i = a.indexOf("="); if (i > 0) cur.arguments[a.slice(0, i)] = a.slice(i + 1); }
if (!calls.length) { console.log("Usage: node call.mjs [--client file] <tool> [key=value ...] [+ <tool> ...]"); process.exit(1); }
const c = connectFrom(client); await c.start();
for (const x of calls) show(`${x.name}(${Object.entries(x.arguments).map(([k, v]) => `${k}: ${v}`).join(", ")})`, await c.call("tools/call", x));
c.close();
