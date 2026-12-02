---
'plot': minor
---

A code repository that declares `Plan source` delivers a finished plan in the planning clone: the fleet's automatic delivery runs `plot-deliver.sh` in the clone, writes its action receipt there, and names the clone's repository in its log lines. The reap and the ref release still run in the code repository and read the delivered plan from the clone's `origin/<default>` through `PLOT_PLAN_FILE`. A planning clone that does not read starts no delivery and logs the reader's reason, and the restriction hold does not ask the code repository's host about the clone's default branch. `plot-reap.sh --plan-slug` now prints a warning when it finds no plan for the slug.

<!--
plan: docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md
bumps:
  skills:
    plot: minor
-->
