---
'@plot-pm/board': patch
---

Under `Shape gates: disagree` or `all`, a plan whose `Issue:` names a ticket with a fleetd start record under `.plot/state/ticket-plans/`, and whose newest shape round holds no juror letter, now takes the person arm of the approval with the cause `shape-juror-absent`. `plot-approve.mjs` refuses it under `PLOT_UNATTENDED=1` and `POST /api/approve` answers 409 on the agent arm, both naming the ticket and the missing juror letter. A start record that does not decode keeps the person arm; no record changes nothing.

<!--
plan: docs/plans/2026-12-08-a-cycle-plan-is-questioned-before-it-joins.md
bumps:
  skills:
    plot: patch
-->
