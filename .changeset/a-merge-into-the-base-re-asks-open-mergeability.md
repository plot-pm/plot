---
'plot': patch
---

The PR index reads a PR's `conflicting` within three PR passes after a merge into its base, so fleetd's conflict arm starts the fixer for it instead of waiting for the 24 h full read.

<!--
plan: docs/plans/2026-12-08-a-merge-into-the-base-re-asks-open-mergeability.md
bumps:
  skills:
    plot: patch
-->
