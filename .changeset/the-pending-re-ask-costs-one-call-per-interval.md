---
'plot': patch
---

fleetd's re-ask of pending and failing PRs costs at most one extra open-PR listing per 5 minutes once their fast re-asks are spent, however many such PRs are open. Before, each PR kept its own 5-minute schedule, and five or more pending PRs added about one listing to every PR pass.

<!--
plan: docs/plans/2026-12-07-the-pending-re-ask-costs-one-call-per-interval.md
bumps:
  skills:
    plot: patch
-->
