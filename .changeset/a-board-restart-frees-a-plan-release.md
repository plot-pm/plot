---
'@plot-pm/board': patch
---

A board that restarts during `POST /api/release` no longer blocks the plan: the route marks the run before it answers 202, and `GET /api/release/<slug>` reads a dead board's marker as `failed`, so the next POST starts.

<!--
plan: docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md
bumps:
  skills: {}
-->
