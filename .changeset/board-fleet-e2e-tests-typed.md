---
'plot': patch
---

The board, fleet and e2e tests typecheck under `strict`: their 46 entries leave the pending list of `scripts/tsconfig.node-ts.json`, and `pnpm typecheck` covers them.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: patch
-->
