---
'@plot-pm/board': patch
---

A plan that exists only on its own branch now carries its author on the board: the author of the commit on that branch that added the plan, read through the new `Refs.branchPlanAuthors`, fills the card's `author`, the plan estate's owner fields and fleetd's served branch plans, so «Mine» counts the plan for its author. The served branch plans gain an optional `author`, so `SNAPSHOT_PROTOCOL` rises to 12, and a board and a fleetd of different builds fall back to the board's own reads until both run the same build.

<!--
plan: docs/plans/2026-12-07-a-branch-only-plan-carries-its-author.md
bumps:
  skills:
    plot: patch
-->
