// v0.22: package installs by coding agents. When an agent runs npm/pnpm/yarn/bun add, pip/uv/poetry/pipx install,
// cargo add/install, gem install or go get/install, Saktum reads which packages it asks for and checks:
//   1. look-alike names: one or two characters away from a popular package (a common way to slip in malware);
//   2. known vulnerabilities (optional, online): the public OSV database, queried with names and exact versions only.
// No dependencies beyond the standard library, so the same checks run in the hook, the CLI and the browser.
import { POPULAR_MCP_PACKAGES } from "./popular-mcp.js";

export type Ecosystem = "npm" | "PyPI" | "crates.io" | "RubyGems" | "Go";
export interface PackageRef { ecosystem: Ecosystem; name: string; version?: string; raw: string }

// The most-installed packages per ecosystem (public download rankings; names only). Used to spot look-alikes, never to
// grade a package. Deliberately short: a look-alike is only meaningful against a name people commonly type.
export const POPULAR_PACKAGES: Record<Ecosystem, readonly string[]> = {
  npm: ["react", "react-dom", "lodash", "express", "axios", "typescript", "webpack", "vite", "next", "vue", "chalk", "commander", "debug", "dotenv",
    "moment", "dayjs", "uuid", "jest", "vitest", "mocha", "eslint", "prettier", "babel-loader", "@babel/core", "@babel/preset-env", "ts-node", "tsx",
    "nodemon", "rimraf", "glob", "semver", "yargs", "minimist", "body-parser", "cors", "jsonwebtoken", "bcrypt", "bcryptjs", "mongoose", "mongodb",
    "mysql2", "pg", "redis", "ioredis", "sequelize", "prisma", "@prisma/client", "zod", "yup", "joi", "socket.io", "ws", "node-fetch", "cross-env",
    "concurrently", "husky", "lint-staged", "tailwindcss", "postcss", "autoprefixer", "sass", "styled-components", "classnames", "clsx", "redux",
    "@reduxjs/toolkit", "react-router", "react-router-dom", "rxjs", "graphql", "apollo-server", "@apollo/client", "puppeteer", "playwright",
    "@playwright/test", "cheerio", "jsdom", "sharp", "multer", "passport", "helmet", "morgan", "winston", "pino", "fs-extra", "inquirer", "ora",
    "colors", "kleur", "picocolors", "esbuild", "rollup", "parcel", "turbo", "nx", "lerna", "electron", "three", "d3", "chart.js", "openai",
    "@anthropic-ai/sdk", "@modelcontextprotocol/sdk", "langchain", "@langchain/core", "ai", "firebase", "firebase-admin", "@aws-sdk/client-s3",
    "aws-sdk", "stripe", "twilio", "nodemailer", "date-fns", "luxon", "immer", "zustand", "swr", "@tanstack/react-query", "formik", "react-hook-form",
    "@types/node", "@types/react", "tslib", "core-js", "regenerator-runtime", "qs", "form-data", "mime", "ms", "nanoid", "ethers", "web3"],
  PyPI: ["requests", "numpy", "pandas", "boto3", "botocore", "urllib3", "setuptools", "certifi", "idna", "charset-normalizer", "python-dateutil",
    "six", "pyyaml", "typing-extensions", "packaging", "pip", "wheel", "cryptography", "cffi", "pycparser", "attrs", "jinja2", "markupsafe", "click",
    "flask", "django", "fastapi", "uvicorn", "starlette", "pydantic", "pydantic-core", "sqlalchemy", "alembic", "psycopg2", "psycopg2-binary",
    "pymysql", "redis", "celery", "pytest", "pytest-cov", "coverage", "tox", "black", "ruff", "flake8", "mypy", "isort", "pylint", "scipy",
    "scikit-learn", "matplotlib", "seaborn", "pillow", "opencv-python", "torch", "torchvision", "tensorflow", "keras", "transformers", "tokenizers",
    "datasets", "huggingface-hub", "accelerate", "openai", "anthropic", "langchain", "langchain-core", "llama-index", "tiktoken", "httpx",
    "aiohttp", "websockets", "beautifulsoup4", "lxml", "scrapy", "selenium", "playwright", "pyjwt", "python-dotenv", "rich", "typer", "tqdm",
    "loguru", "protobuf", "grpcio", "google-cloud-storage", "google-api-python-client", "azure-storage-blob", "paramiko", "fabric", "docker",
    "kubernetes", "ansible", "jupyter", "notebook", "ipython", "pyarrow", "polars", "networkx", "sympy", "statsmodels", "xgboost", "lightgbm",
    "mcp", "fastmcp", "streamlit", "gradio", "colorama", "termcolor", "tabulate", "simplejson", "orjson", "ujson", "marshmallow", "gunicorn"],
  "crates.io": ["serde", "serde_json", "tokio", "rand", "clap", "anyhow", "thiserror", "reqwest", "log", "env_logger", "tracing", "regex", "chrono",
    "futures", "hyper", "axum", "actix-web", "syn", "quote", "proc-macro2", "itertools", "once_cell", "lazy_static", "bytes", "uuid", "sqlx", "diesel"],
  RubyGems: ["rails", "rake", "bundler", "rspec", "nokogiri", "puma", "sinatra", "devise", "pg", "redis", "sidekiq", "rubocop", "pry", "faraday",
    "httparty", "json", "activesupport", "activerecord", "aws-sdk-s3", "jwt"],
  Go: ["github.com/gin-gonic/gin", "github.com/gorilla/mux", "github.com/spf13/cobra", "github.com/spf13/viper", "github.com/stretchr/testify",
    "github.com/sirupsen/logrus", "go.uber.org/zap", "github.com/google/uuid", "gorm.io/gorm", "github.com/go-redis/redis", "github.com/labstack/echo",
    "github.com/aws/aws-sdk-go", "google.golang.org/grpc", "github.com/golang-jwt/jwt", "github.com/joho/godotenv"]
};

const unquote = (t: string) => t.replace(/^['"]|['"]$/g, "");

/** Split "name@version" (npm), "name==version" (Python), "name@version" (cargo add), "name -v version" handled by caller. */
function splitNpm(spec: string): { name: string; version?: string } {
  const s = unquote(spec);
  const at = s.lastIndexOf("@");
  if (at > 0) return { name: s.slice(0, at), version: s.slice(at + 1) || undefined };
  return { name: s };
}
function splitPy(spec: string): { name: string; version?: string } {
  const s = unquote(spec).replace(/\[[^\]]*\]/, "");
  const m = s.match(/^([A-Za-z0-9_.-]+)\s*(==|~=|>=|<=|!=|>|<)?\s*([^,;\s]*)/);
  if (!m) return { name: s };
  return { name: m[1]!, ...(m[2] === "==" && m[3] ? { version: m[3] } : {}) };
}
const isPackageArg = (t: string) => !t.startsWith("-") && !/^(\.{0,2}\/|~\/|[A-Za-z]:\\|file:|git\+|https?:|link:|workspace:)/.test(unquote(t)) && !/\.(tgz|tar\.gz|whl|zip|gem|crate)$/i.test(t) && !/[\\]/.test(t);

/** The packages one shell command (already split into parts by the caller, or a whole command) asks to install. */
export function packageInstalls(command: string): PackageRef[] {
  const out: PackageRef[] = [];
  const parts = command.split(/&&|\|\||;|\||\n/).map((s) => s.trim().replace(/^(sudo\s+|time\s+|env\s+)+/, "").replace(/^([A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "")).filter(Boolean);
  for (const p of parts) {
    const t = p.split(/\s+/);
    const exe = (t[0] ?? "").replace(/^.*[\\/]/, "").replace(/\.(cmd|exe)$/i, "");
    const sub = t[1] ?? "";
    let args: string[] = [];
    let eco: Ecosystem | undefined;
    // flags that take a value (skip the value)
    const valueFlags = new Set(["--registry", "--prefix", "-C", "--cwd", "--filter", "-F", "--index-url", "-i", "--extra-index-url", "--target", "-t", "--python", "-p", "--with", "--version", "-v", "--source", "--path", "--git", "--branch", "--tag", "--rev", "--features", "--group", "-G"]);
    const rest = (from: number) => { const xs: string[] = []; for (let i = from; i < t.length; i++) { const a = t[i]!; if (valueFlags.has(a)) { i++; continue; } if (/^--?[A-Za-z-]+=/.test(a)) continue; xs.push(a); } return xs; };
    if (["npm", "pnpm", "yarn", "bun", "cnpm"].includes(exe) && ["install", "i", "add", "isntall", "in", "ins", "inst", "insta", "instal"].includes(sub)) { eco = "npm"; args = rest(2); }
    else if (exe === "npx" || exe === "bunx" || (exe === "pnpm" && sub === "dlx")) { eco = "npm"; const r = rest(exe === "pnpm" ? 2 : 1).filter((x) => !x.startsWith("-")); args = r.slice(0, 1); }
    else if (/^pip3?(\.\d+)?$/.test(exe) && sub === "install") { eco = "PyPI"; args = rest(2); }
    else if (/^python3?(\.\d+)?$/.test(exe) && t[1] === "-m" && /^pip3?$/.test(t[2] ?? "") && t[3] === "install") { eco = "PyPI"; args = rest(4); }
    else if (exe === "uv" && sub === "pip" && t[2] === "install") { eco = "PyPI"; args = rest(3); }
    else if (exe === "uv" && sub === "add") { eco = "PyPI"; args = rest(2); }
    else if (exe === "uv" && sub === "tool" && t[2] === "install") { eco = "PyPI"; args = rest(3); }
    else if (exe === "uvx") { eco = "PyPI"; args = rest(1).filter((x) => !x.startsWith("-")).slice(0, 1); }
    else if ((exe === "poetry" || exe === "pdm" || exe === "rye") && sub === "add") { eco = "PyPI"; args = rest(2); }
    else if (exe === "pipx" && (sub === "install" || sub === "run")) { eco = "PyPI"; args = rest(2).filter((x) => !x.startsWith("-")).slice(0, sub === "run" ? 1 : undefined); }
    else if (exe === "cargo" && (sub === "add" || sub === "install")) { eco = "crates.io"; args = rest(2); }
    else if (exe === "gem" && sub === "install") { eco = "RubyGems"; args = rest(2); }
    else if (exe === "go" && (sub === "get" || sub === "install")) { eco = "Go"; args = rest(2); }
    if (!eco) continue;
    if (eco === "PyPI" && args.includes("-r")) args = args.filter((a, i) => a !== "-r" && args[i - 1] !== "-r");
    for (const a of args.filter(isPackageArg)) {
      if (/^[-.]/.test(a) || a === "." || a.includes("/") && eco !== "Go" && !a.startsWith("@")) continue;
      const sv = eco === "npm" ? splitNpm(a) : eco === "PyPI" ? splitPy(a) : eco === "Go" ? (() => { const [n, v] = unquote(a).split("@"); return { name: n!, version: v && v !== "latest" ? v.replace(/^v/, "") : undefined }; })() : splitNpm(a);
      if (!sv.name || sv.name.length > 214) continue;
      out.push({ ecosystem: eco, name: sv.name.toLowerCase(), ...(sv.version && /^\d/.test(sv.version) ? { version: sv.version } : {}), raw: a.slice(0, 120) });
    }
  }
  return out;
}

/** Edit distance where swapping two neighbouring letters counts as one change (typo-squats often swap letters). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[m]![n]!;
}
const normPy = (s: string) => s.toLowerCase().replace(/[-_.]+/g, "-");

/** The popular package this name imitates, if any. Exact popular names, @types/*, and names the rules allow are fine. */
export function packageLookalike(p: Pick<PackageRef, "ecosystem" | "name">, allow: readonly string[] = []): string | undefined {
  const list = p.ecosystem === "npm" ? [...POPULAR_PACKAGES.npm, ...POPULAR_MCP_PACKAGES] : POPULAR_PACKAGES[p.ecosystem];
  const name = p.ecosystem === "PyPI" ? normPy(p.name) : p.name.toLowerCase();
  const norm = (x: string) => (p.ecosystem === "PyPI" ? normPy(x) : x.toLowerCase());
  if (list.some((x) => norm(x) === name) || allow.some((x) => norm(x) === name) || name.startsWith("@types/")) return undefined;
  const base = (s: string) => s.replace(/^@[^/]+\//, "");
  for (const pop of list) {
    const q = norm(pop);
    // same name under a different scope: @evil/sdk vs @anthropic-ai/sdk (only for distinctive names)
    if (q.startsWith("@") && name.startsWith("@") && base(q) === base(name) && base(q).length >= 8) return pop;
    if (q.length < 6) continue;                                // short names collide by chance (react/preact)
    const d = levenshtein(name, q);
    if (d > 0 && d <= (q.length >= 12 ? 2 : 1)) return pop;
    // separators swapped or added: python-dateutil vs python_dateutil handled by normPy; reqeusts handled by distance
  }
  return undefined;
}

export interface OsvHit { ref: PackageRef; ids: string[] }
const OSV_ECO: Record<Ecosystem, string> = { npm: "npm", PyPI: "PyPI", "crates.io": "crates.io", RubyGems: "RubyGems", Go: "Go" };
/** Known vulnerabilities for exact versions, from the public OSV database (https://osv.dev). Sends package names and
 *  versions only. Packages without an exact version are skipped (the version that would install is unknown). Returns
 *  undefined when OSV cannot be reached in time, so a caller can say "not checked" instead of "clean". */
export async function osvCheck(refs: PackageRef[], o: { timeoutMs?: number; fetchImpl?: typeof fetch; endpoint?: string } = {}): Promise<OsvHit[] | undefined> {
  const withVersion = refs.filter((r) => r.version);
  if (!withVersion.length) return [];
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 2500);
  try {
    const res = await (o.fetchImpl ?? fetch)(o.endpoint ?? "https://api.osv.dev/v1/querybatch", { method: "POST", signal: ctrl.signal, headers: { "content-type": "application/json", "user-agent": "saktum" },
      body: JSON.stringify({ queries: withVersion.map((r) => ({ package: { name: r.name, ecosystem: OSV_ECO[r.ecosystem] }, version: r.version })) }) });
    if (!res.ok) return undefined;
    const j = (await res.json()) as { results?: { vulns?: { id: string }[] }[] };
    return (j.results ?? []).flatMap((x, i) => (x.vulns?.length ? [{ ref: withVersion[i]!, ids: x.vulns.map((v) => String(v.id).slice(0, 40)).slice(0, 10) }] : []));
  } catch { return undefined; } finally { clearTimeout(t); }
}
