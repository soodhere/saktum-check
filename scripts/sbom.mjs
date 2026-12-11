// The CycloneDX 1.5 SBOM is written by scripts/bundle.mjs (v0.24) from esbuild's list of what was actually bundled,
// with each package's licence. This script checks it is there and matches the current bundle, and copies it if asked.
// Usage: node scripts/sbom.mjs [out=dist-bundle/saktum.sbom.cdx.json]
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
const src = "dist-bundle/saktum.sbom.cdx.json", out = process.argv[2] ?? src;
if (!existsSync(src)) { console.error("No SBOM: run pnpm bundle first."); process.exit(1); }
const bom = JSON.parse(readFileSync(src, "utf8"));
const hash = createHash("sha256").update(readFileSync("dist-bundle/saktum.mjs")).digest("hex");
if (bom.metadata?.component?.hashes?.[0]?.content !== hash) { console.error("The SBOM does not match dist-bundle/saktum.mjs: run pnpm bundle again."); process.exit(1); }
const unlicensed = bom.components.filter((c) => !c.licenses?.length).map((c) => c.name);
if (out !== src) copyFileSync(src, out);
console.log(`SBOM: ${bom.components.length} bundled packages${unlicensed.length ? `; no licence declared: ${unlicensed.join(", ")}` : ", each with its licence"} -> ${out}`);
