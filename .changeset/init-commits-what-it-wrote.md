---
'plot': minor
---

`/plot-init` asks once whether to commit the files it wrote, and on a yes makes one local commit and pushes nothing. `plot-adopt.mjs` stores `git status` and a content hash per listed path in `.plot/state/adoption.json` before the adoption's first write, and `plot-adopt.mjs commit` commits each path that is new since that snapshot. A file that was dirty before the adoption and changed after it stays out of the commit and is named with the command that commits it; a dirty file the adoption did not touch is named nowhere. The template is copied only where `.plot/templates/plan.md` is absent.

<!--
plan: docs/plans/2026-12-31-init-commits-what-it-wrote.md
bumps:
  skills:
    plot-init: minor
-->
