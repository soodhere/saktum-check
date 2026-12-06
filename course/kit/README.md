# Saktum Academy practice kit

A pretend customer database (an MCP server with four tools) and small helper scripts. Nothing real is touched.
Course: https://saktum.vercel.app/learn

- `node agent.mjs [client file]`: a scripted agent (read, small change, DROP TABLE).
- `node call.mjs [--client file] <tool> key=value [+ <tool> ...]`: call tools yourself in one session.
- `node gateway-call.mjs <token|none> <server> <tool> key=value`: call the Saktum gateway.
- `node make-trust.mjs [receipt log]`: write trust.json with a log's signing key.
- `node whoami.mjs <key file>`: show a key's identity (creates the key if missing).
- `node coding-agent.mjs`: a pretend coding agent that sends four actions to the Claude Code hook (lesson 16).
- `client*.json`: client configurations the lessons use. `policies.cedar`, `flows.json`: rules for lesson 7.
- `reset.ps1` (Windows) or `./reset.sh` (Mac, Linux): start again.
