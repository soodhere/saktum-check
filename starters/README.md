# Starters: Saktum in front of your MCP client, no code changes

Each file puts Saktum's proxy between an MCP client and a server (here the reference memory server). Replace the server
command with yours, and point `--mandate` at your agent's signed mandate (`saktum agent create`, or start from
`saktum draft`). Every call is then decided before it runs, with a signed receipt.

| Client | File | Where it goes |
| --- | --- | --- |
| Claude Desktop | `claude-desktop.json` | merge into `claude_desktop_config.json` |
| Cursor | `cursor-mcp.json` | `.cursor/mcp.json` in your project |
| VS Code | `vscode-mcp.json` | `.vscode/mcp.json` in your workspace |
| Any client that launches a command (LangGraph's and OpenAI's MCP clients, others) | see below | the server command |

For a client that takes a command and arguments, use:

```text
command: npx
args: ["-y", "saktum@latest", "proxy", "--mandate", "agent-mandate.json", "--enforce",
       "--receipts", "receipts.jsonl", "--", "npx", "-y", "@modelcontextprotocol/server-memory"]
```

For a remote server, wrap it the same way with `saktum bridge <url>` after `--`.
