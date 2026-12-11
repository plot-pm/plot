---
'plot': patch
---

A full PR read that stops at its row limit keeps the stored rows past the cut and stores the PR index as `complete: false` with `truncated: true`, so the index no longer claims a wholeness the read lacked. The PR pass narrows against such a store, and fleetd's merged-set delta accepts it where it holds as many merged rows as the plain listing asks. `PR_INDEX_VERSION` is 10.

<!--
plan: docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md
-->
