#!/usr/bin/env node
// The npm entry point (v0.24): a small file that runs coding-agent hooks from its own lean code, and hands every other
// command to the full single-file CLI (saktum.mjs) next to it. A hook then skips parsing about 2 MB of code it never uses.
import { fastHook, runFastHook } from "./fastargs.js";
import * as hooks from "./hooks.js";
const fast = fastHook(process.argv.slice(2));
if (fast) await runFastHook(hooks, fast);
else await import(new URL("./saktum.mjs", import.meta.url).href);
