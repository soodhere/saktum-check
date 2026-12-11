// Build the single-file CLI (dist-bundle/saktum.mjs) for the private beta: Node 20+, no install, packs and contracts embedded.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

const pkg = JSON.parse(readFileSync("packages/cli/package.json", "utf8"));
const metas = [];
metas.push((await build({
  metafile: true,
  entryPoints: ["packages/cli/dist/entry.js"],
  outfile: "dist-bundle/saktum.mjs",
  bundle: true, platform: "node", format: "esm", target: "node20", minify: false, legalComments: "inline",
  banner: { js: `// Saktum Check ${pkg.version} (private beta). Licensed Apache-2.0; bundled dependencies keep their own licences.\nimport { createRequire as __saktumCreateRequire } from "node:module";\nconst require = __saktumCreateRequire(import.meta.url);` }
})).metafile);
// v0.24: the npm launcher: hooks run from this small file; every other command loads saktum.mjs next to it.
metas.push((await build({
  metafile: true,
  entryPoints: ["packages/cli/dist/launcher.js"],
  outfile: "dist-bundle/saktum-launcher.mjs",
  bundle: true, platform: "node", format: "esm", target: "node20", minify: false, legalComments: "inline",
  banner: { js: `// Saktum Check ${pkg.version} launcher. Licensed Apache-2.0; bundled dependencies keep their own licences.\nimport { createRequire as __saktumCreateRequire } from "node:module";\nconst require = __saktumCreateRequire(import.meta.url);` }
})).metafile);
const launcher = readFileSync("dist-bundle/saktum-launcher.mjs");
writeFileSync("dist-bundle/saktum-launcher.mjs.sha256", `${createHash("sha256").update(launcher).digest("hex")}  saktum-launcher.mjs\n`);
console.log(`dist-bundle/saktum-launcher.mjs  ${(launcher.length / 1024).toFixed(0)} KB`);
const bytes = readFileSync("dist-bundle/saktum.mjs");
const sha = createHash("sha256").update(bytes).digest("hex");
writeFileSync("dist-bundle/saktum.mjs.sha256", `${sha}  saktum.mjs\n`);
console.log(`dist-bundle/saktum.mjs  ${(bytes.length / 1024).toFixed(0)} KB  sha256 ${sha}`);

// v0.24: a CycloneDX SBOM of exactly what the two files contain (from esbuild's list of bundled inputs).
const pkgs = new Map();
for (const m of metas) for (const input of Object.keys(m.inputs)) {
  if (!input.includes("node_modules/")) continue;
  let d = dirname(resolve(input));
  while (d.includes("node_modules")) {
    const pj = join(d, "package.json");
    if (existsSync(pj)) { const j = JSON.parse(readFileSync(pj, "utf8")); if (j.name && j.version) { pkgs.set(`${j.name}@${j.version}`, j); break; } }
    d = dirname(d);
  }
}
const purl = (n, v) => `pkg:npm/${n.startsWith("@") ? "%40" + n.slice(1) : n}@${v}`;
const licence = (j) => { const l = typeof j.license === "string" ? j.license : j.license?.type; return l ? [/^[A-Za-z0-9.+-]+$/.test(l) ? { license: { id: l } } : { expression: l }] : []; };
const fileHash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const at = process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString() : new Date().toISOString();
const bom = {
  bomFormat: "CycloneDX", specVersion: "1.5", serialNumber: `urn:uuid:${randomUUID()}`, version: 1,
  metadata: { timestamp: at, tools: { components: [{ type: "application", name: "saktum scripts/bundle.mjs (esbuild metafile)" }] },
    component: { type: "application", "bom-ref": purl("saktum", pkg.version), name: "saktum", version: pkg.version, purl: purl("saktum", pkg.version), licenses: [{ license: { id: "Apache-2.0" } }],
      hashes: [{ alg: "SHA-256", content: fileHash("dist-bundle/saktum.mjs") }] } },
  components: [...pkgs.values()].sort((a, b) => a.name.localeCompare(b.name)).map((j) => ({ type: "library", "bom-ref": purl(j.name, j.version), name: j.name, version: j.version, purl: purl(j.name, j.version), licenses: licence(j) })),
  dependencies: [{ ref: purl("saktum", pkg.version), dependsOn: [...pkgs.values()].map((j) => purl(j.name, j.version)).sort() }]
};
writeFileSync("dist-bundle/saktum.sbom.cdx.json", JSON.stringify(bom, null, 2) + "\n");
console.log(`dist-bundle/saktum.sbom.cdx.json  ${bom.components.length} bundled packages`);
