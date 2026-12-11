// Which calls take the hook fast path (v0.24): only `hook claude-code|cursor|generic` with options this parser knows.
// Anything else (--help, an unknown option) goes to the full CLI, which explains it.
export type FastHook = { which: "claude-code" | "cursor" | "generic"; o: { rules?: string; orgRules?: string; detector?: string; agent: string } };
export function fastHook(a: string[]): FastHook | undefined {
  if (a[0] !== "hook" || !["claude-code", "cursor", "generic"].includes(a[1] ?? "")) return undefined;
  const o: FastHook["o"] = { agent: "agent" }; const keys: Record<string, "rules" | "orgRules" | "detector" | "agent"> = { "--rules": "rules", "--org-rules": "orgRules", "--detector": "detector", "--agent": "agent" };
  for (let i = 2; i < a.length; i++) {
    const eq = a[i]!.indexOf("="); const flag = eq > 0 ? a[i]!.slice(0, eq) : a[i]!; const inline = eq > 0 ? a[i]!.slice(eq + 1) : undefined;
    const k = keys[flag]; if (!k) return undefined;
    const v = inline ?? a[++i]; if (v === undefined) return undefined; o[k] = v;
  }
  if (a[1] !== "generic" && o.agent !== "agent") return undefined;
  return { which: a[1] as FastHook["which"], o };
}
/** Run a fast-path hook with the hooks module given (imported statically or dynamically by the caller). */
export async function runFastHook(h: typeof import("./hooks.js"), fast: FastHook): Promise<void> {
  const { agent, ...o } = fast.o;
  if (fast.which === "claude-code") { process.exitCode = 0; await h.runClaudeCodeHook(o); }
  else if (fast.which === "cursor") { process.exitCode = 0; await h.runCursorHook(o); }
  else process.exitCode = await h.runGenericHook({ ...o, agent });
}
