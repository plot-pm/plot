---
'plot': patch
---

`plot-dispatch.sh --release` prints `pinned at` only for a pin that `plot-pinned-delete.mjs` read back: on exit 0, and with the restore command on exit 1, where git refused the delete, and on exit 5 after the read-back. The bundle verifies a failed delete with one timed fetch of the branch, says `origin/<branch> was already gone` rather than `deleted` where the branch was absent, drops the stale `refs/remotes/origin/<branch>`, and prints git's stderr on exit 1. A throw inside the bundle exits 5, and names the pin with its restore command where the throw came after the read-back. Any exit other than 0, 1, 3 and 4, such as 127 for a missing `node`, prints `the pinned delete exited <code>` and the next step, and prints a pin only where the bundle wrote one.

<!--
plan: docs/plans/2026-12-08-a-claim-release-prints-only-a-pin-it-wrote.md
bumps:
  skills:
    plot-dispatch: patch
-->
