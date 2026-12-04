---
'plot': patch
---

`plot-fleetctl.sh --start` keeps every stopped branch whose restart was refused for a retryable reason or failed, with its desk path, in the stopped-branches record; it clears the record only when every branch restarted, reached review, finished or holds no work.

<!--
plan: docs/plans/2026-12-03-a-restart-keeps-its-records.md
bumps:
  skills:
    plot-fleet: patch
-->
