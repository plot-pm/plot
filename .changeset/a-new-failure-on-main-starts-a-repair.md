---
'plot': patch
---

A red default branch whose later commit fails in other jobs than the first red commit now starts the repair at once, instead of waiting on the first red commit's re-run. The repair record stores the first red commit's failing job names as `firstRedFailing`, and a failed GitHub Actions run names its failing jobs as `failingJobs`. A record opened before this change compares nothing. Restart fleetd once after these changes merge.

<!--
plan: docs/plans/2026-11-21-fleet-state-is-read-whole-and-from-one-home.md
bumps:
  skills:
    plot: patch
-->
