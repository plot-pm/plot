---
'plot': patch
---

`plot-fleetctl.sh --stop` writes the stop marker `.plot/state/fleet-stopped` after a confirmed unload, `--start` removes it before it works, and `--status` reports `install=stopped` for a unit file with a stop marker. A normal stop no longer reads as a `--start` that did not finish. The summary line's exit codes are unchanged, and the board reads `stopped` as down.

<!--
plan: docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md
bumps:
  skills:
    plot-fleet: patch
-->
