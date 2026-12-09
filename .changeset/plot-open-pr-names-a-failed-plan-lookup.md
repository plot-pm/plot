---
'plot': patch
---

`plot-open-pr.sh` refuses a plan lookup that did not read instead of opening a PR with no plan title. `board/plot-plan-for-branch.mjs` exits 2 with one stderr line for an unreadable repository, planning clone, plan directory or plan parse, and keeps exit 1 for a branch no plan names; the opener checks that the lookup bundle exists and refuses every exit other than 0 and 1 with the code and the bundle's text.

<!--
plan: docs/plans/2026-12-08-a-heading-slice-records-its-pr.md
bumps:
  skills:
    plot: patch
-->
