---
'plot': minor
---

The PreToolUse gates run from two entries. `board/plot-gate.mjs`, behind `plot-gates.sh`, answers `bundle-commit`, `state`, `sprint-member`, `controller`, `phase` and `main-checkout`. The new `board/plot-work-gate.mjs`, behind the new `plot-work-gates.sh`, answers the fleet gates `brief-name`, `work-controller` and `brief-push`, and `role-deny` by name only. `hooks/hooks.json` registers both launchers, and a role agent's `PLOT_ROLE_GATE` names `plot-work-gate.mjs`. A missing work bundle allows the call and says so, and the public entry still answers.

<!--
plan: docs/plans/2026-12-15-public-plot-narrows-to-planning.md
bumps:
  skills:
    plot: minor
-->
