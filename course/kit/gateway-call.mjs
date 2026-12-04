// Call the Saktum gateway over HTTP. Usage: node gateway-call.mjs <token|none> <server> <tool> [key=value ...]
const [token, server, tool, ...kv] = process.argv.slice(2);
if (!tool) { console.log("Usage: node gateway-call.mjs <token|none> <server> <tool> [key=value ...]"); process.exit(1); }
const args = Object.fromEntries(kv.map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
const res = await fetch(`http://127.0.0.1:${process.env.GATEWAY_PORT ?? 4320}/mcp/${server}`, { method: "POST", headers: { "content-type": "application/json", ...(token && token !== "none" ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) });
const body = await res.json().catch(() => ({}));
const text = body.error?.message ?? (body.result?.content ?? []).map((c) => c.text).join(" ") ?? "";
console.log(`HTTP ${res.status}: ${text || body.error || JSON.stringify(body)}`);
