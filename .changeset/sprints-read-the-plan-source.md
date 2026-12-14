---
'plot': patch
'@plot-pm/board': patch
---

The board and the fleet read the active sprints from `origin/<default branch>` through their `active/` symlinks. A member added on the ref shows in `/api/board` and `/api/fleet` while the checkout has not pulled it (#4230).

<!--
plan: docs/plans/2026-12-14-sprints-read-the-plan-source.md
bumps:
  skills:
    plot: patch
-->
