---
'plot': minor
---

A new bundle, `skills/plot/scripts/board/plot-plugin-install.mjs`, answers which Plot install applies to a repository: the registry reading, the scope, the version and the `installPath`. An unread `installed_plugins.json` answers `unread`, never `no-install`. The board probe's report adds `artifact_version`, and the gate reader and the board probe read the registry through one `PluginRegistry` port. With no usable install, the plugin-root search takes the newest copy under `cache/` and the `marketplaces/` checkout only where no other copy exists. The adoption guide's `PLOT_SCRIPTS` points at the installed copy.

<!--
plan: docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md
bumps:
  skills:
    plot: minor
    plot-fleet: patch
-->
