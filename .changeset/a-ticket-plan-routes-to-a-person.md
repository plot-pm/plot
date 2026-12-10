---
'plot': patch
---

With `Auto-admit` on and `Shape gates` not `off`, fleetd's admission pass writes one `next-sprint` `route` line per plan PR, head and cause for a Draft ticket plan whose approval needs a person: `shape-h`, `shape-disagreement`, `shape-o`, or `shape-juror-absent` once the shape round of the head has ended. The line takes its severity from the finding's first `same-sprint` route line on the ticket's first covered head. The sprint close lists these lines under "Ticket plans waiting for a person" and counts none of them as a finding.

<!--
plan: docs/plans/2026-12-08-a-cycle-plan-is-questioned-before-it-joins.md
bumps:
  skills:
    plot: patch
-->
