---
'plot': minor
'@plot-pm/board': minor
---

The board's agent panel and agent row menu show Amend and Hold for edit (or Lift edit hold) for every agent, disabled with the reason the domain gives. Amend posts `POST /api/amend` with an instruction and starts one new agent run on the slice's desk; Hold for edit and Lift edit hold post `POST /api/edit-hold` and `POST /api/edit-hold-lift`. The board payload carries the edit holds of this machine's desks, and the controller gate refuses a shell call of the three routes and names the bundle.

<!--
plan: docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md
bumps:
  skills:
    plot: minor
-->
