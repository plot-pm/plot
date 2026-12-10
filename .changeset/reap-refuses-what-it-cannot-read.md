---
'plot': patch
---

`plot-reap` keeps a row whose tip could not be read as `tip-unread` in every mode, and a dry run that could not write its record ends its summary `recorded=0`, names the cause on stderr and exits 1. The `copy-then-reap` repair from reconcile always names `plot-reap.sh --dry-run`, then `plot-reap.sh --yes`, so a branch whose slug differs from its plan's slug is reaped too.

<!--
plan: docs/plans/2026-12-10-reap-refuses-what-it-cannot-read.md
bumps:
  skills:
    plot: patch
-->
