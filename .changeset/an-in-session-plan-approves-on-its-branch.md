---
'plot': patch
---

`plot-approve` and `POST /api/approve` record the approval of an in-session plan with `Impl: same branch` on its work branch, in the caller's checkout, and the dry-run names that branch. Before, the booking cut a worktree from the default branch, where the plan does not exist yet, and refused with `<plan> is not present in .worktrees/.plot-approve-…`. A plan that neither the checkout nor the default branch holds now refuses before any write and names the branch to check out.

<!--
plan: docs/plans/2026-12-01-an-in-session-plan-approves-on-its-branch.md
bumps:
  skills:
    plot-approve: patch
-->
