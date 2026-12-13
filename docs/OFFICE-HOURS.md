# Rules office hours

Free help to put rules on your coding agents, based on what they actually do.

1. Run `npx saktum replay --markdown` on a machine where your team's coding agent (Claude Code or Codex) has been working.
   It reads the agent's history on that machine and prints **counts only**: how many actions, and how many the default
   rules would have blocked or sent to a person. No paths, commands or project names.
2. Open an issue with the **Rules office hours** template and paste the output, plus which agents you use and what
   worries you most. (Rather not post publicly? Say so in a short issue without the numbers and we will find another way.)
3. Within about a day you get back a `.saktum/agents.yml` tuned to your team: what to block, what to ask a person about,
   what to allow without friction, and the commands to try it in observe mode first:

   ```sh
   npx saktum rules init --git-hooks     # then replace .saktum/agents.yml with the tuned file
   npx saktum replay                     # check the tuned rules against the same history
   ```

What we never ask for: secrets, file paths, company names, source code or access to your systems. It is free and stays
free; if it helps, a star on the repository or listing your repository with the `saktum-rules` topic helps others find it.
