---
'plot': patch
---

`/plot-init` writes `.plot/agent-settings.json` with one allow rule per script call the board-started sessions make, by script name and subcommand, and no install path, so the file stays valid after a plugin update. It denies by name every script that merges, closes, holds, delivers, releases, deletes a ref or books a state, `plot-host.sh pr-merge` among them. A file an earlier `/plot-init` wrote is rewritten; a file a person wrote, or one that does not parse, is kept and named.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot-init: patch
-->
