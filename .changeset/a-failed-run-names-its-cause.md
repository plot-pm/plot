---
'plot': patch
---

A new domain rule, `runFailureCause`, names the cause of a head's failed CI runs as `runner`, `change` or `unknown` from each failed job's name, step names and time-limit reading. Two new `## Plot Config` keys, `Runner steps` and `Aggregate steps`, name the project's own runner steps and its aggregate step. No caller reads the rule yet.

<!--
plan: docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md
bumps:
  skills:
    plot: patch
-->
