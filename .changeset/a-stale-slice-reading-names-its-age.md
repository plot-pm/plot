---
'plot': patch
---

A slice that reads merged from the PR index or the foreign PR store while the host is throttled, rate-limited or failing now carries the store's read time as `readingAge`, and the board shows it as `as of YYYY-MM-DD HH:MM UTC` on the slice's line and row. A fresh host answer carries no read time.

<!--
plan: docs/plans/2026-11-28-a-merged-slice-reads-the-store-first.md
bumps:
  skills:
    plot: patch
-->
