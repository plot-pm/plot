---
"plot": patch
"@plot-pm/board": patch
---

The board places a PR that no fleet actor moves under You › Blocks delivery with the reason `no-actor`. The reason reads the run log's newest `nobody` line on the PR's head: `ci-red-attempts-spent` reads "Fix CI", `conflict-attempts-spent` reads "Resolve" with the conflict cell "fixer budget spent", and a refused fixer start reads "Repair the fixer" with the refusal as its consequence. A missing run log or line places nothing.

<!--
plan: docs/plans/2026-12-05-handoffs.md
bumps:
  skills:
    plot: patch
-->
