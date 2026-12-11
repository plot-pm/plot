---
'plot': patch
---

`/plot-deliver --verify` runs in a repository that adopts Plot as an installed plugin: where `origin/<default>` holds no Plot bundles, `plot-verify.mjs prepare` builds only `pin/`, uses the installed Plot as the tools, records `toolsSource` and `toolsRoot` in `run.json`, and prints `tools-root:`. A repository that vendors Plot keeps its tools tree. `tools-unavailable` names both places it checked.

<!--
plan: docs/plans/2026-12-11-verify-runs-the-installed-plot-in-an-adopting-repository.md
bumps:
  skills:
    plot-deliver: patch
    plot: patch
-->
