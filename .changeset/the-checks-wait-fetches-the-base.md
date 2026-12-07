---
'plot': patch
---

The worker loop's checks wait fetches the PR's base from origin before it re-reads mergeability on each pass after the first, so a conflicting merge that lands on the base mid-wait now hands the agent a merge-and-push correction. A fetch that does not answer `present` skips the read and keeps the mergeability the host reported on entry.

<!--
plan: docs/plans/2026-12-07-the-checks-wait-fetches-the-base-before-a-conflict-read.md
-->
