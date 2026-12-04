---
'plot': patch
---

A branch that one plan marks deferred and another plan holds live no longer shows as claimed twice on the board. `doubleClaimedBranches` skips a deferred branch line, so only live claims count; two or more plans holding the branch live still show as claimed twice.

<!--
plan: docs/plans/2026-12-04-a-deferred-branch-is-not-claimed-twice.md
bumps:
  skills:
    plot: patch
-->
