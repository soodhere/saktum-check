# Writing your own check pack

A check pack is a plain file. A bank can add its own policy, and an assurance firm its own validation steps, and run them
the same way as Saktum's packs, recorded the same verifiable way.

```bash
npx saktum packs new acme-policy --title "Acme agent tool policy"   # a pack with one check and a README
npx saktum check --packs ./acme-policy -- <command that starts the server>
npx saktum packs digest ./acme-policy                              # pin the exact checks for reruns
```

## A check

```yaml
  - id: acme-policy.descriptions.present
    title: Every tool has a usable description
    severity: medium            # critical, high, medium, low, or info (info never lowers the grade)
    safety: passive             # passive: reads what the server declares; active: calls tools (only on servers you own, or with an invitation)
    steps: [{ action: analyse, analyser: short-descriptions }]
    fix: Describe what each tool does in a full sentence.
    references: ["Acme policy 4.2"]
```

The analysers are listed in `docs/CHECKS.md` (for example `hidden-instructions`, `secrets`, `annotations-present`,
`context-cost`, `data-out`). Behaviour checks use `action: call` steps with expected results; copy one from
`packs/functional.yaml`.

## Rules that keep packs trustworthy

- Give every pack a `version`, and change it when a check changes. Reruns record the pack id, version and hash, and
  `saktum reproduce` only compares runs of the same version.
- Publish the pack, or its digest, with your results, so others can rerun exactly what you ran.
- Active checks only against servers you own, or with the owner's signed invitation (`saktum invite create`).
