# A team assessment you run yourselves (about 10 minutes)

What your team's coding agents can reach and what they have done, without a vendor, an endpoint agent or an upload.

## 1. Each developer (2 minutes each)

```sh
npx saktum exposure --out "$(hostname).json"     # what every agent client on this machine can reach (read-only)
npx saktum replay --markdown > "$(hostname)-replay.md"   # what the agent did in the last 30 days, counts only
npx saktum check --agent-files .                 # in each repository: planted instructions, risky hooks, secrets
```

`exposure` reads agent configuration files only; it never starts a server or calls a tool. Nothing leaves the machine.
Look at each file before you share it.

## 2. One person merges (2 minutes)

```sh
npx saktum exposure --merge *.json --html team-exposure.html
```

One page: which agents reach which tools, what is exposed, and the fix for each finding.

## 3. Decide (5 minutes)

- Repositories where agents block or ask nothing today: `npx saktum rules init --git-hooks`, in observe mode first.
- Agent files with high findings: fix them, then add the check to CI (`agent-files: high` in the GitHub Action).
- Want the evidence for a security review? `npx saktum review-pack` (see docs/PILOT.md).

Want help reading the results? See docs/OFFICE-HOURS.md.
