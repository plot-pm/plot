---
'plot': patch
---

`plot-fleetctl.sh --start`, `--restart` and `--status` print one line of the fleet controls in force before the supervisor loads and before the `summary:` line: each of Auto-dispatch, Auto-review, Auto-verify and Auto-design `on` or `off`, `(config)` after a switch that `.plot/state/fleet-controls.json` does not hold, the parallel-agents cap, and the file's path. The new `plot-fleet-controls.mjs` bundle reads them through the fleet settings store.

<!--
plan: docs/plans/2026-12-02-the-fleet-controls-say-who-changed-them.md
bumps:
  skills:
    plot-fleet: patch
-->
