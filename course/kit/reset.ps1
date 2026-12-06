# Saktum Academy: reset the practice kit to a clean start (keeps the scripts).
Copy-Item .\client.original.json .\client.json -Force
Copy-Item .\gateway.original.json .\gateway.json -Force
Remove-Item .\agent, .\manual, .\quorum, .\evidence, .\gateway-data, .\saktum-demo, .\.saktum, .\.claude -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item .\trust.json, .\session.trace.json, .\receipts.csv, .\report.html, .\draft.yaml, .\ledger.jsonl, .\agent-mandate.learned.json, .\exposure.html -Force -ErrorAction SilentlyContinue
Get-ChildItem .\client.json.saktum-backup-* -ErrorAction SilentlyContinue | Remove-Item -Force
Write-Host "Practice kit reset." -ForegroundColor Green
