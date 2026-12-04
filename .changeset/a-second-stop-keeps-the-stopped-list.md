---
'plot': patch
---

`plot-fleetctl.sh --stop` merges the branches it stopped into the stopped-branches record instead of replacing it, so a second `--stop` that finds no running agent keeps the first stop's list and the next `--start` restarts it.

<!--
plan: docs/plans/2026-12-03-a-restart-keeps-its-records.md
bumps:
  skills:
    plot-fleet: patch
-->
