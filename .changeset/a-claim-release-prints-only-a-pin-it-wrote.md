---
'plot': patch
---

`plot-dispatch.sh --release` prints `pinned at` only for a pin that `plot-pinned-delete.mjs` read back: on exit 0, and on exit 1 with the restore command, where git refused the delete. The bundle verifies a failed delete with one timed fetch of the branch, says `origin/<branch> was already gone` rather than `deleted` where the branch was absent, drops the stale `refs/remotes/origin/<branch>`, and prints git's stderr on exit 1. A throw inside the bundle exits 5. Any exit other than 0, 1, 3 and 4, such as 127 for a missing `node`, prints `the pinned delete exited <code>`, no pin, and the next step.

<!--
plan: docs/plans/2026-12-08-a-claim-release-prints-only-a-pin-it-wrote.md
bumps:
  skills:
    plot-dispatch: patch
-->
