---
'plot': patch
---

The budget ledger rotates on macOS `/bin/bash` 3.2: `plot-budget.sh` names its scratch files with `${BASHPID:-$RANDOM}`, so a host call no longer ends with `BASHPID: unbound variable` once `budget.tsv` is older than 24 h. `scripts/check-bash32-syntax.sh` refuses a bare `$BASHPID` as its ninth construct.

<!--
plan: docs/plans/2026-12-08-the-budget-rotates-on-bash-32.md
bumps:
  skills:
    plot: patch
-->
