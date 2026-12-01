---
'@plot-pm/board': patch
---

The board words a `failed` desk whose ending record names `reason: stopped` as `stopped by <actor>` on the branch row and the Fleet row, instead of `worker crashed — exited 143`. A desk with no ending record, an unreadable one, or one with any other reason keeps the crash note, and the restart action stays shown.

<!--
plan: docs/plans/2026-11-30-the-board-reads-an-operator-stop.md
bumps:
  skills:
    plot: patch
-->
