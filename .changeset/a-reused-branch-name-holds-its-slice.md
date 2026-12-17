---
'plot': patch
---

A slice of a Draft, Design or Approved plan whose branch name a slice of another plan also names, and whose name has a merged pull request, holds as `branch-name-reused`. The plan walk reads it `unknown`, delivery does not confirm it, the queue holds it, the merge memo keeps its desk, and `plot-release-refs.sh` keeps its remote ref. `plot-ask.mjs branch-reuse` and `/plot-reconcile` section 14a list each held slice with the plan to rename. `plot-release-refs.sh` now asks its reap rule through the `plot-ask.mjs` bundle, so it also works in a plugin install.

<!--
plan: docs/plans/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch.md
bumps:
  skills:
    plot: patch
    plot-reconcile: patch
-->
