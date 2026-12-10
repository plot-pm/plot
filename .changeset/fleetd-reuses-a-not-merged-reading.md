---
'plot': patch
---

fleetd's merge memo holds a branch's reading across ticks: a `merged` reading at any age and a `not-merged` or unanswered one for 10 minutes, under one domain rule (`mergeReadingReusable`, `MERGE_REASK_MS`). An unchanged branch costs one `pr-merged` call per 10 minutes rather than one per tick. The idle pass reads the memo and holds no reading of its own; the hand-over check still asks the host.

<!--
plan: docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md
bumps:
  skills:
    plot: patch
-->
