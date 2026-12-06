// A pretend coding agent: sends three actions to Saktum's Claude Code hook, exactly as Claude Code would, and prints
// each answer. Usage: node coding-agent.mjs
import { spawnSync } from "node:child_process";
const actions = [
  { tool_name: "Bash", tool_input: { command: "npm test" } },
  { tool_name: "Bash", tool_input: { command: "git push origin main" } },
  { tool_name: "Bash", tool_input: { command: "git push --force origin main" } },
  { tool_name: "Read", tool_input: { file_path: ".env" } }
];
for (const a of actions) {
  const input = JSON.stringify({ session_id: "academy", cwd: process.cwd(), hook_event_name: "PreToolUse", ...a });
  const r = spawnSync("saktum", ["hook", "claude-code"], { input, encoding: "utf8", shell: process.platform === "win32" });
  const out = r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : { permissionDecision: "allow (no rule applies)" };
  console.log(`${(a.tool_input.command ?? `${a.tool_name} ${a.tool_input.file_path}`).padEnd(30)} -> ${out.permissionDecision.toUpperCase()}${out.permissionDecisionReason ? `: ${out.permissionDecisionReason}` : ""}`);
}
