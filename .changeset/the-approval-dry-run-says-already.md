---
'plot': patch
---

`plot-approve.sh --dry-run` reports what the real run would write: on a plan already approved with its `Approved:` record it prints `phase=already record=already` and announces no phase flip, no `Approved:` fill and no in-session TSV row, and it announces a hold or sprint write only where the real run would make one.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot: patch
-->
