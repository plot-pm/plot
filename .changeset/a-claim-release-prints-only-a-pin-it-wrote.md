---
'plot': patch
---

`plot-dispatch.sh --release` prints `pinned at` only when `plot-pinned-delete.mjs` exits 0. The bundle reads the pin back before the delete, verifies a failed delete with `git ls-remote --exit-code`, and prints git's stderr on exit 1. Any other exit, such as 127 for a missing `node`, prints `the pinned delete exited <code>` and no pin.

<!--
plan: docs/plans/2026-12-08-a-claim-release-prints-only-a-pin-it-wrote.md
bumps:
  skills:
    plot-dispatch: patch
-->
