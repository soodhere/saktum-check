# Saktum in your observability tool

Observability shows your own team what happened. Saktum proves it to people who don't have your login: an auditor, a
regulator, a partner company. Keep both: Saktum's receipts export as OpenTelemetry traces, so its decisions sit next to
your other traces.

```bash
npx saktum receipts export .saktum/receipts/session-s1.jsonl --otel traces.json          # OTLP/JSON file
npx saktum receipts export receipts.jsonl --endpoint http://localhost:4318               # send to an OTLP/HTTP collector
```

Point `--endpoint` at an OpenTelemetry Collector, or at any service that accepts OTLP/HTTP. Nothing is sent unless you
run the command.

## What each span carries

One span per receipt, named `execute_tool <tool>`, with the OpenTelemetry GenAI and MCP attribute names where they exist:

| Attribute | Value |
| --- | --- |
| `gen_ai.operation.name` | `execute_tool` |
| `gen_ai.tool.name`, `gen_ai.tool.call.id` | the tool, and the receipt's envelope id |
| `gen_ai.agent.id` | the agent's key (or mandate identity) |
| `gen_ai.conversation.id`, `mcp.session.id` | the session, when the receipt has one |
| `mcp.method.name` | `tools/call` (MCP receipts); coding-agent actions carry `saktum.protocol` instead |
| `server.address` | the server or service |
| `error.type` | `saktum.blocked` when Saktum stopped the call |
| `saktum.outcome`, `saktum.reason`, `saktum.code`, `saktum.flags` | the decision, why, the rule, and flags such as `would-deny` (observe mode) or `approval-requested` |
| `saktum.stated_reason` | the agent's own reason, when the gateway asks for it (`proxy --stated-reason`) |
| `saktum.receipt.seq`, `saktum.receipt.entry_hash`, `saktum.receipts.verified` | where to find the signed receipt, and whether the chain verified on export |

The span is a pointer; the receipt is the evidence. Anyone can verify the receipt offline with
`npx saktum receipts verify <file>`, without access to your observability account.

## Status

The attribute names follow the OpenTelemetry semantic conventions for GenAI and MCP. Tested against the OTLP/JSON format
in Saktum's test suite; confirm in your own tool before relying on a specific view, and tell us what you find
(`npx saktum feedback`).
