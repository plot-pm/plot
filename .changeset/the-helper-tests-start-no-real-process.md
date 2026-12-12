---
'plot': patch
---

`plot-fleetctl.sh --status` reads the process list once per block instead of once per candidate pid. The fleetctl tests end the `sleep 30` they start, and tests now cover the bounded-run listener counts, the local-checks control at a real path, the `build.mjs` prune call, the `old-label` entry and the review nits of #1895 and #1945.

<!--
plan: docs/plans/2026-12-12-the-helper-tests-start-no-real-process.md
bumps:
  skills:
    plot: patch
-->
