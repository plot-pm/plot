---
'plot': patch
---

The nine shipped helper scripts under `skills/plot/scripts/`, the board and fleet build tools, the seven corpus recorders and the seven repo tools under `scripts/` typecheck under `scripts/tsconfig.node-ts.json` and leave its `exclude` list. Their behaviour does not change: each shipped script prints the same output and exits with the same code, and the board bundles build byte-identical.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: patch
-->
