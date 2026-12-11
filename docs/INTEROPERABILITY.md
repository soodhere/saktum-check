# Interoperability: MCP and A2A (v0.24)

What Saktum speaks, and how that was tested. Every number here can be re-run with the commands below.

## MCP

| | Supported |
| --- | --- |
| Protocol versions | 2025-11-25 (requested first), 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07: whatever the server picks is recorded in the signed result (`target.protocolVersion`) |
| Transports | stdio, Streamable HTTP, and SSE for older servers |
| Client library | the official MCP TypeScript SDK (version listed in the release SBOM, `saktum.sbom.cdx.json`) |

MCP has no official conformance test suite at the time of writing, so Saktum makes no MCP conformance claim. `saktum check`
itself tests a server's protocol behaviour (initialisation, tool listing, errors, sign-in discovery) and reports it.

## A2A

`saktum a2a-proxy` governs the **JSON-RPC** binding (A2A 1.0 and 0.3 method names). It serves the peer's agent card with the
endpoint rewritten to the proxy, and removes the HTTP+JSON and gRPC interfaces it does not govern, so callers cannot go
around it. Because the rewrite changes the card, the peer's card signatures are removed (the `x-saktum-card` header says
so); check the peer's original card with `saktum check --agent-card <peer>` or let the proxy do it with `--verify-card`.

### Conformance (official A2A TCK)

Run on 8 Dec 2026 with the official A2A Technology Compatibility Kit (`a2aproject/a2a-tck`, commit `5e6f37c`, A2A 1.0),
JSON-RPC transport, against the TCK's own sample agent (Python, `a2a-sdk` 1.4.1):

| Target | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| The sample agent directly | 85 | 3 | 175 |
| The same agent behind `saktum a2a-proxy --allow-method '*'` | 87 | 1 | 175 |

- The one failure through the proxy (`CORE-SEND-003`, unsupported media type) is the sample agent's own: it fails the same
  way without the proxy.
- Two tests pass only through the proxy (`CARD-CACHE-001`): the proxy adds `Cache-Control: max-age=300` to the agent card when
  the peer sends none.
- Skipped tests are optional capabilities the sample agent does not declare, and the other transports.
- With the default method allow-list (`SendMessage`, `GetTask` and their 0.3 names), other methods are refused by design and
  those tests fail: that is the proxy doing its job, not a conformance gap.

To reproduce:

```bash
git clone https://github.com/a2aproject/a2a-tck && cd a2a-tck && uv venv -p 3.15 && uv pip install -e .
# start the sample agent (sut/a2a-python) on :9999, then:
npx saktum a2a-proxy --upstream http://localhost:9999 --port 9998 --allow-method '*'
./run_tck.py --sut-host http://localhost:9998 --transport jsonrpc
```
