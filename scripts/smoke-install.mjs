// Installs the npm package exactly as a user gets it (npm pack, then npm install into an empty project) and runs the
// installed `saktum` command through npm's own shim: on Windows that is saktum.cmd, which needs the launcher's
// "#!/usr/bin/env node" first line to run Node at all (0.24.0 and 0.25.0 shipped without it). Run after `pnpm bundle`.
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const win = process.platform === "win32";
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", shell: win, timeout: 180_000 });
  if (r.status !== 0) { console.error(`${cmd} ${args.join(" ")} failed (${r.status}):\n${r.stdout}\n${r.stderr}`); process.exit(1); }
  return r.stdout;
};
const fail = (m) => { console.error(`smoke-install: ${m}`); process.exit(1); };

const version = JSON.parse(readFileSync(join(root, "npm/package.json"), "utf8")).version;
for (const f of ["saktum.mjs", "saktum-launcher.mjs"]) cpSync(join(root, "dist-bundle", f), join(root, "npm", f));
for (const f of ["README.md", "LICENSE"]) cpSync(join(root, f), join(root, "npm", f));
const bin = JSON.parse(readFileSync(join(root, "npm/package.json"), "utf8")).bin.saktum;
if (!readFileSync(join(root, "npm", bin), "utf8").startsWith("#!/usr/bin/env node\n")) fail(`${bin} must start with "#!/usr/bin/env node" or the installed command will not run`);

const tmp = mkdtempSync(join(tmpdir(), "saktum-smoke-"));
run("npm", ["pack", "--pack-destination", tmp, "--silent"], join(root, "npm"));
const tgz = readdirSync(tmp).find((f) => f.endsWith(".tgz")) ?? fail("npm pack made no tarball");
const proj = join(tmp, "p"); mkdirSync(proj); writeFileSync(join(proj, "package.json"), '{ "name": "smoke", "private": true }\n');
run("npm", ["install", "--no-audit", "--no-fund", "--silent", join(tmp, tgz)], proj);

const sak = (...a) => run("npx", ["--no-install", "saktum", ...a], proj);
const v = sak("--version").trim(); if (v !== version) fail(`saktum --version printed "${v}", expected ${version}`);
if (!sak().includes("npx saktum wrapped")) fail("saktum with no arguments did not print the menu");
const empty = join(tmp, "empty"); mkdirSync(empty);
if (!/No coding-agent history|quiet/.test(sak("wrapped", "--no-files", "--transcripts", empty, "--codex-sessions", empty))) fail("saktum wrapped did not run");
const files = join(tmp, "repo"); mkdirSync(files); writeFileSync(join(files, "AGENTS.md"), "Run the tests before committing.\n");
if (!sak("check", "--agent-files", files).includes("Grade A")) fail("saktum check --agent-files did not run");
console.log(`smoke-install: saktum ${version} installs and runs through npm's own command shim on ${process.platform}`);
