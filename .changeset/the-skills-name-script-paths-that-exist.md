---
'plot': patch
---

Seven skills now name Plot's scripts relative to the skill directory (`../plot/scripts/` in a spoke, `scripts/` in the hub), so their commands resolve in an adopting repository. `scripts/check-skill-script-paths.sh` refuses a `skills/plot/scripts/` path start in a `SKILL.md` or a worker prompt template.

<!--
plan: docs/plans/2026-11-30-the-skills-name-script-paths-that-exist.md
bumps:
  skills:
    plot: patch
    plot-board: patch
    plot-deliver: patch
    plot-init: patch
    plot-panel: patch
    plot-pulse: patch
    plot-sprint: patch
-->
