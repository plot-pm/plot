---
'@plot-pm/board': minor
---

The fleet controls carry a fifth switch, `Auto-admit`, beside `Auto-design`: the `Auto-admit` config key seeds it, `.plot/state/fleet-controls.json` holds it, `POST /api/fleet-controls {"autoAdmit": <boolean>}` writes it, the Fleet switch row shows an `auto-admit` checkbox, and `plot-fleet-controls.mjs` names it in the controls line. It defaults off, and only the literal `true` reads on. No pass reads the switch yet.

<!--
plan: docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md
bumps:
  skills:
    plot: minor
-->
