---
'plot': patch
---

`scripts/check-marketplace-paths.sh` fails CI when a shipped script, skill, package source or the adoption guide builds a path into `~/.claude/plugins/marketplaces/`, and names the file and line. The plugin rule, the artifact search and the board probe are allowlisted by name with their reasons.

<!--
plan: docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md
bumps:
  skills:
    plot: patch
-->
