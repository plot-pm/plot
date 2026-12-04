---
'plot': patch
---

The board's bundle-drift status line now names the cause and the action: "The board runs older code than <file>: the file changed after the board started. Restart the board to load it." Where the spawn contract still matches the gate's, it adds that the runs the board starts are not affected. `plot-fleetctl.sh --status` prints `last tick: <N>s ago (a busy tick writes at most every 60 s)` without the internal label "(evidence, not the verdict)".

<!--
plan: docs/plans/2026-12-04-the-bundle-drift-line-says-what-to-do.md
bumps:
  skills:
    plot: patch
-->
