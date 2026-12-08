---
'plot': patch
---

fleetd's merge pass stops retrying a PR that the host reports as merged or closed. The pass tries it once per head and writes one `failed: pr-not-open` line; a new head or a newer index row makes it a candidate again. Before, one stale OPEN row produced a merge attempt and a run-log line on every pass, 1,079 times on one head.

<!--
plan: docs/plans/2026-12-08-a-closed-pr-is-tried-once-per-head.md
bumps:
  skills:
    plot: patch
-->
