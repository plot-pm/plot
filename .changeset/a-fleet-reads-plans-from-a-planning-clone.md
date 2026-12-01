---
'plot': minor
---

A code repository's `Plan source` key names a local clone of its planning repository: fleetd fetches the clone on each scan beat, and the scan, the queue, the pulse and the foreign PR pass read plans at the clone's `origin/<default>`. Only a slice line whose `owner/repo:` prefix or `owner/repo#N` arrow names this repository is started here. An unreadable clone, a failed fetch, a clone of this repository and an unfinished plan of this repository's own (`two-homes`) read no plans and claim nothing.

<!--
plan: docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md
bumps:
  skills:
    plot-init: minor
-->
