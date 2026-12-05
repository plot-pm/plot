---
'plot': patch
---

A continuation on a desk with no manifest writes the new manifest with no `sliceRuns` count, so the loop's first run reads 1 rather than 2 and a write-path desk gets the full `Slice max runs` budget.

<!--
plan: docs/plans/2026-12-05-a-continuation-counts-one-run.md
bumps:
  skills:
    plot: patch
-->
