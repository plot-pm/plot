---
'plot': patch
---

`plot-review` no longer writes `success` on a pull request that changes no file. Where the change against the merge base touches no file, or only `PLOT-BLOCKED` markers, it starts no reviewer, writes `plot/review: failure` with the reason `empty-change`, and exits 3; a later push that changes files is reviewed as usual.

<!--
plan: docs/plans/2026-12-08-a-review-of-an-empty-change-writes-failure.md
bumps:
  skills:
    plot: patch
-->
