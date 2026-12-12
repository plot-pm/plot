---
'plot': patch
---

`planPhaseOf` reads a plan's phase as `plot-plan-meta.sh` does: `State:` wins over `Phase:`, fenced lines are skipped, and a `State:` value with no known word reads `UNKNOWN` rather than falling through to front matter. `doubleClaimedBranches` skips a group whose plans all read a terminal phase and a plan with no phase, as section 14 of `plot-reconcile-scan.sh` does. Two corpus tests compare each pair. `parsePhaseMap` names a wrong-case prefix and both holders of a duplicated member.

<!--
plan: docs/plans/2026-12-11-the-phase-parser-and-double-claim-sweep-have-corpus-pairs.md
bumps:
  skills:
    plot: patch
-->
