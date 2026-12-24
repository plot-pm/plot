---
'plot': patch
---

A one-slice `Impl: same branch` plan that only its work branch holds now reads on that branch: `plot-open-pr.sh` opens its PR against the default branch, `plot-record-pr.sh` records `→ #N` in the checkout of the work branch and pushes it, and `plot-ask.mjs shape-drift` finds the plan there.

<!--
plan: docs/plans/2026-12-21-a-same-branch-plan-works-after-the-path.md
bumps:
  skills:
    plot: patch
    plot-implement: patch
-->
