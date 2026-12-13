// Build the website's in-page exposure check: the real exposure code, with heavy modules swapped for stand-ins.
import { build } from "esbuild";
import { resolve } from "node:path";
const heavy = /\/(analysers|v018|draft|policy)\.js$/;
await build({
  entryPoints: [resolve("web/exposure-entry.ts")], bundle: true, format: "iife", platform: "browser", minify: true, target: "es2020",
  outfile: process.argv[2] ?? "web/dist/exposure-check.js", legalComments: "none",
  plugins: [{ name: "stub-heavy", setup(b) { b.onResolve({ filter: heavy }, (a) => (a.importer.includes("testkit-core") ? { path: resolve("web/stub-heavy.ts") } : undefined)); } }],
  banner: { js: "/* Saktum exposure check (Apache-2.0). Runs in your browser; nothing is uploaded. https://github.com/soodhere/saktum-check */" }
});
await build({
  entryPoints: [resolve("web/agentfiles-entry.ts")], bundle: true, format: "iife", platform: "browser", minify: true, target: "es2020",
  outfile: process.argv[3] ?? "web/dist/agent-files-check.js", legalComments: "none",
  plugins: [{ name: "stub-heavy", setup(b) { b.onResolve({ filter: heavy }, (a) => (a.importer.includes("testkit-core") ? { path: resolve("web/stub-heavy.ts") } : undefined)); } }],
  banner: { js: "/* Saktum agent files check (Apache-2.0). Runs in your browser; nothing is uploaded. https://github.com/soodhere/saktum-check */" }
});
console.log("built");
