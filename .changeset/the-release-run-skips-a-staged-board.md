---
'plot': patch
---

The release run no longer fails when npm refuses to publish a board version it already holds. `.dev/scripts/publish-board.sh` now publishes `@plot-pm/board`, prints npm's output, and skips where npm refuses with E409 (staged) or E403 (published) for the board's own version; every other failure exits with npm's code.

<!--
plan: docs/plans/2026-12-30-the-release-run-skips-a-staged-board.md
-->
