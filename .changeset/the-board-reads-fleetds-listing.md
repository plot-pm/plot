---
'plot': patch
'@plot-pm/board': patch
---

fleetd writes its carried PR listing to `.plot/state/index/scan-listing.json`, and the board's scan, `plot-scan-walk.mjs` and a cold fleetd read that file before they ask the host, for at most 120 s after its host read.

<!--
plan: docs/plans/2026-12-10-the-board-reads-fleetds-listing.md
bumps:
  skills:
    plot: patch
-->
