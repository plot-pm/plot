---
'plot': patch
---

The release run no longer fails when npm refuses to publish a board version it already holds. `.dev/scripts/publish-board.sh` now publishes `@plot-pm/board`, prints npm's output, and skips where npm refuses with E409 (staged) or E403 (published) for the board's own version; every other failure exits with npm's code. For 3.3.1, the run on booking commit `63ee33175` read no 0.39.0 from `npm view` after the release merge `667e2466f` had published it, and showed red.

<!--
plan: docs/plans/2026-12-30-the-release-run-skips-a-staged-board.md
-->
