---
'plot': patch
---

fleetd's tick takes the merged set from the PR index with no host call while the index's `at` is younger than the PR pass's current interval, and prints `merged-set=whole(store)` with `req=0`. The hourly whole listing and the carried heads stay.

<!--
plan: docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md
-->
