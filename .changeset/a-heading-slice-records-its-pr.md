---
'plot': patch
---

`plot-record-pr.sh` records the PR of a slice whose branch sits in its heading: `annotateSlicePr` writes `PR: #N` into the `(Branch: …)` group, refuses a slice whose heading already carries a PR, and refuses a cross-repo reference into a heading as `heading-takes-no-repo`.

<!--
plan: docs/plans/2026-12-08-a-heading-slice-records-its-pr.md
bumps:
  skills:
    plot: patch
-->
