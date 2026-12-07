---
'@plot-pm/board': patch
---

`plot-design.mjs restart` refuses `plan-unreadable` and deletes nothing where the plan on `idea/<slug>-spec` cannot be listed or read, and pins the branch tip at `refs/plot/reaped/<branch>/<sha>` before each delete, refusing `unpinned` where the tip does not resolve or the pin fails.

<!--
plan: docs/plans/2026-12-07-a-spec-restart-refuses-an-unreadable-plan.md
bumps:
  skills:
    plot: patch
-->
