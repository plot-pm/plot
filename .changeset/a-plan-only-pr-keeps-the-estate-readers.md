---
'plot': patch
---

A pull request that changes only plan or sprint files runs the estate readers in CI besides `gates`: `test/reconcile/parser.test.mjs` and the eight corpus tests that read this repository's plans and sprints. `plot-local-checks.mjs` prints their commands for such a change. A change limited to story or panel files still runs `gates` alone.

<!--
plan: docs/plans/2026-12-09-a-plan-only-pr-keeps-the-estate-readers.md
bumps:
  skills:
    plot: patch
-->
