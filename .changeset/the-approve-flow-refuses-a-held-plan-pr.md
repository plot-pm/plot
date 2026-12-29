---
'plot': patch
---

The approve flow refuses a plan PR that a person holds as `person-hold`, and a hold record it cannot read as `pr-hold-unreadable`, before it marks the PR ready, merges it or writes the approval. The refusal names the lift command.

<!--
plan: docs/plans/2026-12-29-the-approve-flow-refuses-a-held-plan-pr.md
bumps:
  skills:
    plot-approve: patch
-->
