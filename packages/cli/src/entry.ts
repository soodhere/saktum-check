// Saktum's entry point for the single-file bundle (saktum.mjs, v0.24). Coding-agent hooks run on every agent action, so
// they take a fast path that initialises only hooks.ts and the lean core; every other command loads the full CLI.
// (In one bundle, dynamic imports are initialised only when reached.) npm installs a smaller launcher in front of this
// file (launcher.ts) so hooks also skip parsing the full bundle.
import { fastHook, runFastHook } from "./fastargs.js";
const fast = fastHook(process.argv.slice(2));
if (fast) await runFastHook(await import("./hooks.js"), fast);
else { (globalThis as { __saktumRunMain?: boolean }).__saktumRunMain = true; await import("./main.js"); }
