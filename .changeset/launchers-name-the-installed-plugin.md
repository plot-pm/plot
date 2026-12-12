---
'plot': patch
---

`/plot-fleet --start` fills the fleetd unit with the `plot-fleetd.mjs` of the install that `installed_plugins.json` names for the repository, and prints the registry word where it keeps its own copy. `--status` prints `STALE UNIT` for a loaded unit that names another bundle, and `--start` reloads it. A launcher run from a marketplace checkout refuses where the registry names an installed copy, and names that copy. `plot-verify` reports the applicable install beside the running bundle.

<!--
plan: docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md
bumps:
  skills:
    plot: patch
-->
