---
'plot': patch
---

A merge into the default branch now stacks onto one unsettled code commit: fleetd's merge arm, `plot-ask.mjs merge` and the board's merge pass a tip whose commits past a green, fresh `settled` commit include at most 1 code commit, where the PR shares no path with it and the merge-tree is clean. They refuse `stack-full` for a second code commit or a line of more than 5 commits, and `paths-overlap` naming the shared paths and the commit.

<!--
plan: docs/plans/2026-12-10-main-takes-a-second-merge-before-the-first-settles.md
bumps:
  skills:
    plot: patch
-->
