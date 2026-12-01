// saktum bridge (v0.10): a remote MCP server (Streamable HTTP) presented as a local stdio server, so the proxy can
// govern it unchanged:  saktum proxy --mandate m.json --enforce -- saktum bridge https://host/mcp
// Headers (for example Authorization) are forwarded and never logged.
import { createInterface } from "node:readline";

export async function runBridge(url: string, headers: Record<string, string>): Promise<number> {
  let session: string | undefined;
  const MAX_RESPONSE = Number(process.env.SAKTUM_MAX_RESPONSE_BYTES ?? 10_000_000);
  const out = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n");
  const rl = createInterface({ input: process.stdin });
  const pending: Promise<void>[] = [];
  const forward = async (line: string) => {
    let msg: { id?: unknown } = {};
    try { msg = JSON.parse(line); } catch { return; }
    try {
      const res = await fetch(url, { method: "POST", body: line, signal: AbortSignal.timeout(30_000),
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "Accept-Encoding": "identity", ...(session ? { "Mcp-Session-Id": session } : {}), ...headers } });
      const sid = res.headers.get("mcp-session-id"); if (sid) session = sid;
      // v0.18: bounded input. Refuse compressed replies (decompression can exceed any limit) and cap the body while reading.
      const enc = (res.headers.get("content-encoding") ?? "identity").toLowerCase();
      if (enc !== "identity" && enc !== "") throw new Error(`upstream sent a compressed reply (${enc}); only identity encoding is accepted`);
      const declared = Number(res.headers.get("content-length") ?? "0");
      if (declared > MAX_RESPONSE) throw new Error(`upstream reply too large (${declared} bytes; limit ${MAX_RESPONSE})`);
      let size = 0; const chunks: Buffer[] = [];
      for await (const ch of (res.body ?? []) as AsyncIterable<Uint8Array>) { size += ch.length; if (size > MAX_RESPONSE) throw new Error(`upstream reply exceeded ${MAX_RESPONSE} bytes`); chunks.push(Buffer.from(ch)); }
      const text = Buffer.concat(chunks).toString("utf8");
      if (msg.id === undefined || res.status === 202) return;
      if (!res.ok && !text.trim()) { out({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: `upstream HTTP ${res.status}` } }); return; }
      if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
        for (const l of text.split(/\r?\n/)) if (l.startsWith("data:")) { const d = l.slice(5).trim(); if (d) process.stdout.write(d + "\n"); }
      } else if (text.trim()) { const j = JSON.parse(text); for (const m of Array.isArray(j) ? j : [j]) out(m); }
    } catch (e) { if (msg.id !== undefined) out({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: `upstream unreachable: ${String((e as Error).message).slice(0, 120)}` } }); }
  };
  rl.on("line", (line) => { if (line.trim()) pending.push(forward(line)); });
  await new Promise<void>((r) => rl.on("close", () => r()));
  await Promise.allSettled(pending);
  if (session) { try { await fetch(url, { method: "DELETE", headers: { "Mcp-Session-Id": session, ...headers } }); } catch { /* best effort */ } }
  return 0;
}
