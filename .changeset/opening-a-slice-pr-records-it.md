---
'plot': patch
---

`plot-open-pr.sh` records the new PR in its plan: after `pr-create` it runs `plot-record-pr.mjs` with the number from the PR URL, so `→ #N` lands on the plan's base or in the planning clone, never on the slice branch. A refused record prints its reason and the opener still exits 0. The shipped worker prompt and `/plot-implement` no longer ask a worker to edit the plan by hand.

<!--
plan: docs/plans/2026-12-02-an-open-slice-pr-shows-on-the-board.md
bumps:
  skills:
    plot: patch
    plot-implement: patch
-->
