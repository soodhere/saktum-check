# Benchmarks

Measured with `node --import tsx scripts/bench-proxy.ts` (300 sequential calls after 20 warm-up calls, the bundled test
server, one machine). Reproduce it on your own hardware: results vary with CPU, disk and Node version.

| | p50 | Notes |
| --- | --- | --- |
| Direct call to the server | 0.17 ms | stdio, no governance |
| Through Saktum's proxy | 0.87 ms | decision, Ed25519 signature, hash-chain receipt write |
| **Overhead** | **about 0.7 ms per call** | about 880 governed calls per second, sequential |

What this does not measure: remote servers (network dominates), approvals (a person decides), very large results,
or concurrency. A language-model call typically takes hundreds of milliseconds to seconds, so governance adds well
under 1% to an agent's step.
