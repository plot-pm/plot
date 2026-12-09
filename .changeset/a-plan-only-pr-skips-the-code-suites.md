---
'plot': patch
---

A pull request that changes only plan, sprint, story or panel files runs the `gates` job alone in CI, and `plot-local-checks.mjs` names such a change and prints no command for it.

<!--
plan: docs/plans/2026-12-08-a-plan-only-pr-skips-the-code-suites.md
bumps:
  skills:
    plot: patch
-->
