---
'plot': patch
---

`plot-fleetctl.sh --start` skips a stopped branch whose recorded desk a person removed, prints `<branch>: skipped — worktree gone`, and restarts the rest of the record. A restart that throws is reported and kept, the pass exits 1 where a restart failed or the record could not be written back, and `--start` prints the exit code and still starts the agents (#4227).

<!--
plan: docs/plans/2026-12-14-a-gone-desk-does-not-stop-the-restart.md
bumps:
  skills:
    plot-fleet: patch
-->
