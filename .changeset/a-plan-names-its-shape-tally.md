---
'plot': minor
---

`plot-plan-checks.mjs shape-tally [plan-dir]` prints one tab-separated line per plan: the newest shape round, the author's letter, the blind juror's letter, their agreement, the `Cited original:` and `Cost:` values, whether the plan is light, and the state of its `### Kept behaviour` list. A summary line gives the count per letter pair and Cohen's kappa, without the verdicts marked `Cited original: yes`. The domain rule `shapeTally` reads the juror's letter through `readJuror`, so it accepts what the panel's gate accepts. The `feature-shapes` skill names the verb for the prospective shape test.

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
-->
