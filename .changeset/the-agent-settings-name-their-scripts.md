---
'plot': patch
---

`/plot-init` writes `.plot/agent-settings.json` with one allow rule per script call the board-started sessions make, `plot-panel.mjs check` and `reconcile` included, each anchored at the absolute scripts directory of the current install and none starting with a wildcard. It denies by name every script that merges, closes, holds, delivers, releases, deletes a ref or books a state, `plot-host.sh pr-merge` among them. The file carries a `PLOT_AGENT_SETTINGS_WRITER` marker; `/plot-init` and every board start rewrite a marked file for the current install, so a plugin update is repaired at the next board start. A file without the marker, or one that does not parse, is kept and named.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot-init: patch
-->
