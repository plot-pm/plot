---
"plot": patch
---

`plot-reap` pins a branch's tip from `refs/heads/<branch>`, so a tag with the same name as the branch no longer makes it pin the tag's commit and delete the branch. Pruning old reaped pins keeps a pinned ref while a younger row still names it, so restoring a branch and reaping it again keeps the second restore command working for its full 30 days.

<!--
plan: docs/plans/2026-12-05-a-pin-names-the-full-ref.md
bumps:
  skills:
    plot: patch
-->
