---
'plot': patch
---

A person can hold one pull request from the board or with `plot-ask.mjs pr-hold <pr>`. fleetd's merge arm, `plot-ask.mjs merge`, the board's merges and a shell `gh pr merge` refuse a held PR as `person-hold`, the agent loop does not mark a held PR ready, and the hold lasts until a person lifts it. A draft is not a hold, and the board says so on a draft row.

<!--
plan: docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md
bumps:
  skills:
    plot: patch
-->
