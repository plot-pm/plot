---
'plot': patch
---

A person's dispatch of a refused slice removes the branch's line from `.plot/state/refused-slices.tsv`, so the queue hands the slice over again. `plot-dispatch.sh`'s hand-over asks `plot-dispatch-command.mjs --hand-over`, which calls the new `RefusedSliceRecord.release` and writes one `dispatch` receipt to the run log. fleetd's auto-dispatch and a `PLOT_UNATTENDED=1` dispatch keep the line and say so.

<!--
plan: docs/plans/2026-12-02-a-person-dispatch-releases-a-refused-slice.md
bumps:
  skills:
    plot-dispatch: patch
-->
