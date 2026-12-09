---
'plot': minor
---

A fixer that finds a HIGH fix outside its slice's `builds:` elements writes `PLOT-REROUTE` with `ticket` or `next-sprint` and a reason, and ends without a commit. fleetd records the reroute on the attempt, writes one `route` line per HIGH key `by fixer`, and logs `fixer-end rerouted`. The HIGH arm reads the reroute on its head: `ticket` goes to the ticket arm, which opens the ticket with the route `same-sprint` and writes the accepted `success`; `next-sprint` holds as `route-next-sprint`. A marker beside a pushed commit logs `failed: reroute-after-commit`, and a marker that does not read logs `failed: reroute-unreadable`.

<!--
plan: docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md
bumps:
  skills:
    plot: minor
-->
