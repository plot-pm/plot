---
'plot': minor
---

A person decides a HIGH finding held for the next sprint: `plot-ask.mjs route-decide <pr> <sha> accept|fixer` and `POST /api/route-decide` record the decision on the PR head, the Delivery tab shows Accept and Send to fixer on a `route-next-sprint` row, the ticket tick writes `plot/review` success for an accepted head once a ticket covers it, and `highArm` answers a fixer step for a `fixer` decision on the head.

<!--
plan: docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md
bumps:
  skills:
    plot: minor
-->
