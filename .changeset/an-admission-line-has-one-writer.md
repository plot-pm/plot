---
'plot': patch
---

The state gate refuses a commit that adds an "admitted by the cycle" line to a sprint file unless `admit` left a receipt under `<sprint path>#admitted <slug>`, and the refusal names `admit`. `admit` writes that receipt immediately before its commit and spends it when the run ends, landed or refused. `plot-state-receipt.sh --unowned` refuses a path holding `#` and a value starting with `admitted `, and writes no receipt for either.

<!--
plan: docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md
bumps:
  skills:
    plot: patch
    plot-sprint: patch
-->
