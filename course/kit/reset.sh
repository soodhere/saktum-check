#!/bin/sh
# Saktum Academy: reset the practice kit to a clean start (keeps the scripts).
cp client.original.json client.json; cp gateway.original.json gateway.json
rm -rf agent manual quorum evidence gateway-data saktum-demo trust.json session.trace.json receipts.csv report.html draft.yaml ledger.jsonl agent-mandate.learned.json client.json.saktum-backup-* .saktum .claude exposure.html
echo "Practice kit reset."
