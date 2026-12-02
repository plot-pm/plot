---
'plot': minor
---

A code repository that declares `Plan source` books a slice's `Started:` line, its brief and its pull request reference in the planning repository: `plot-brief-book.mjs` and `plot-record-pr.sh` commit and push in the planning clone, the recorded reference takes the long form `owner/repo#N`, the slice PR body names the plan as `owner/repo:path`, and the fleet's brief gate and brief ask read the clone. A planning clone that does not read refuses with its reason and writes nothing.

<!--
plan: docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md
bumps:
  skills:
    plot: minor
-->
