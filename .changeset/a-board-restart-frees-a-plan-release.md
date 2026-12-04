---
'@plot-pm/board': patch
---

A release no longer blocks its plan after it ends while no board observes it: `POST /api/release` marks the run with the release script's own pid before it answers 202. `GET /api/release/<slug>` reads `running` while that script lives, across a board restart, and `failed` once it is gone with no exit code, so the next POST starts.

<!--
plan: docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md
bumps:
  skills: {}
-->
