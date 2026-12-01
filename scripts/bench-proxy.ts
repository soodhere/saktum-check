// v0.18 benchmark: latency of tool calls direct to a server versus through Saktum's proxy (same machine, same server).
import { writeFileSync, mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { createMandate } from "../packages/testkit-core/src/index.ts"; import { loadOrCreateKey } from "../packages/sign/src/index.ts"; import { connect } from "../packages/transports/src/index.ts";
const root = new URL("..", import.meta.url).pathname, N = Number(process.env.N ?? 300);
const server = [process.execPath, "--import", "tsx", root + "fixtures/src/good.ts"];
const dir = mkdtempSync(join(tmpdir(), "bench-")), o = loadOrCreateKey(join(dir, "o.json")), a = loadOrCreateKey(join(dir, "a.json"));
writeFileSync(join(dir, "m.json"), JSON.stringify(createMandate({ agentId: a.kid, agentName: "bench", destructive: false, expires: "2099-01-01", tools: ["get_forecast"] }, o)));
async function run(args: string[]) { const s = await connect({ kind: "stdio", command: args[0]!, args: args.slice(1) }); await s.listTools();
  for (let i = 0; i < 20; i++) await s.callTool("get_forecast", { city: "Toronto" });
  const t: number[] = []; const t0 = performance.now();
  for (let i = 0; i < N; i++) { const s0 = performance.now(); await s.callTool("get_forecast", { city: "Toronto" }); t.push(performance.now() - s0); }
  const wall = performance.now() - t0; await s.close(); t.sort((x, y) => x - y);
  return { p50: t[Math.floor(N * 0.5)]!, p95: t[Math.floor(N * 0.95)]!, p99: t[Math.floor(N * 0.99)]!, perSec: N / (wall / 1000) }; }
const direct = await run(server);
const proxied = await run([process.execPath, "--import", "tsx", root + "packages/cli/src/main.ts", "proxy", "--mandate", join(dir, "m.json"), "--agent-key", join(dir, "a.json"), "--enforce", "--receipts", join(dir, "r.jsonl"), "--", ...server]);
const f = (n: number) => n.toFixed(2);
console.log(JSON.stringify({ calls: N, direct, proxied, overhead_p50_ms: +(proxied.p50 - direct.p50).toFixed(2), node: process.version }, null, 2));
console.log(`direct p50 ${f(direct.p50)} ms, proxied p50 ${f(proxied.p50)} ms (overhead ${f(proxied.p50 - direct.p50)} ms incl. signing and the receipt write); proxied ${f(proxied.perSec)} calls/s sequential`);
