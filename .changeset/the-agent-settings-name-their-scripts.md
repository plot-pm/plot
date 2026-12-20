---
'plot': patch
---

`/plot-init` writes `.plot/agent-settings.json` with one allow rule per script call the board-started sessions make, `plot-panel.mjs check` and `reconcile` included, each anchored at the absolute scripts directory of the current install and none starting with a wildcard. It denies by name every script that merges, closes, holds, delivers, releases, deletes a ref or books a state, `plot-host.sh pr-merge` among them. The file carries a `PLOT_AGENT_SETTINGS_WRITER` marker and records the scripts directory it was written for. Only `/plot-init` writes or rewrites a marked file; the board and `plot-ask.mjs` never change it. Where the recorded directory no longer exists, the board disables Create plan, Start work, Create story and Interrogate with the reason "agent settings point to an install that no longer exists — run /plot-init again". A file without the marker is used as it is, and `/plot-init` keeps it and names it, as it does a file that does not parse.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot-init: patch
-->
