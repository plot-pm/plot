---
'plot': patch
---

fleetd's revert arm reads past a Plot-data commit on the default branch that has no CI run, as it reads past a cancelled one, and names the red PR merge beside it. A run-less commit that changes code still holds. The default-branch refresh no longer warns that a declared check matched no run for a head with no run at all.

<!--
plan: docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md
bumps:
  skills:
    plot: patch
-->
