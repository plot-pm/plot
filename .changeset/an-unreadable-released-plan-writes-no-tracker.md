---
"plot": patch
---

A release whose booked plan has an unreadable `plot-plan-meta.sh` line now writes no tracker for that plan: it prints `tracker: skipped — could not read the released plan's issues`, runs neither `plot-issue-status.sh` nor `plot-plan-state.sh` for it, and counts it once as `unreadable` (#2589).

<!--
plan: docs/plans/2026-12-07-an-unreadable-released-plan-writes-no-tracker.md
bumps:
  skills:
    plot-release: patch
-->
