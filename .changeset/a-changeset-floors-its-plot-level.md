---
'plot': patch
---

`check-changeset-packages.sh` refuses a changeset whose `'plot'` level is below the highest skill bump in its `bumps:` block, with the refusal `plot-level-below-bumps` naming the skill and both levels.

<!--
plan: docs/plans/2026-12-11-a-changeset-floors-its-plot-level.md
bumps:
  skills:
    plot: patch
-->
