// Browser entry for the website's agent files check: the same code as `saktum check --agent-files`, run in the page.
// Nothing leaves the browser: the pasted text is checked locally.
import { checkAgentFiles, agentFileKind } from "../packages/testkit-core/src/agentfiles.js";
export function checkText(text: string, path: string) {
  const p = agentFileKind(path) ? path : "CLAUDE.md";
  return checkAgentFiles([{ path: p, text }]);
}
(globalThis as unknown as { saktumAgentFiles: unknown }).saktumAgentFiles = { checkText, kinds: ["CLAUDE.md", "AGENTS.md", "GEMINI.md", ".cursorrules", ".cursor/rules/rule.mdc", ".github/copilot-instructions.md", ".claude/settings.json", ".claude/skills/skill/SKILL.md", ".claude/commands/command.md"] };
