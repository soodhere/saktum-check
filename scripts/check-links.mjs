// Docs CI: every relative link in README.md and docs/*.md must resolve to a file in the repository.
import { readFileSync, existsSync, readdirSync } from "node:fs"; import { dirname, join } from "node:path";
const files = ["README.md", ...readdirSync("docs").filter((f) => f.endsWith(".md")).map((f) => join("docs", f))];
const bad = [];
for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/\]\(([^)\s]+)\)/g)) {
  const t = m[1]; if (/^(https?:|mailto:|#|\.\.\/\.\.\/(issues|discussions|pulls|releases))/.test(t)) continue;
  const p = join(dirname(f), t.split("#")[0]); if (t.split("#")[0] && !existsSync(p)) bad.push(`${f}: ${t}`);
}
if (bad.length) { console.error("Broken relative links:\n" + bad.join("\n")); process.exit(1); }
console.log(`Links OK in ${files.length} files.`);
