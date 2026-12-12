---
'plot': patch
---

`plot-dispatch.sh` and `plot-install-hooks.sh` read the Plot install that applies to the repository through `board/plot-plugin-install.mjs`. Another repository's project install no longer satisfies the `no-implement-skill` check or marks the hooks installer's plugin root as recorded, and the hooks installer reads the registry under `PLOT_PLUGIN_ROOT`. The bundle answers `other-install` where every Plot record belongs to another repository.

<!--
plan: docs/plans/2026-12-12-every-plot-entry-runs-the-installed-plugin.md
bumps:
  skills:
    plot: patch
    plot-dispatch: patch
-->
