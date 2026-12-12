---
'plot': patch
'@plot-pm/board': patch
---

The board runs the Plot plugin that Claude Code installed rather than the marketplace's git checkout. `plot-board-probe.sh` now resolves the plugin artifact from `~/.claude/plugins/installed_plugins.json`: a `local` or `project` install whose `projectPath` is the repository's main checkout, else the `user` install, at `<installPath>/skills/plot/scripts/board/board-server.mjs`. The search of the plugin root, `marketplaces/` first, remains the fallback where there is no registry, no install applies, or the install lacks the artifact, and the new `artifact_registry` and `artifact_install` fields say which. A declared `Board artifact` still wins. The gate contract reader resolves `local` installs too, through the same lookup.

<!--
bumps:
  skills:
    plot: patch
-->
