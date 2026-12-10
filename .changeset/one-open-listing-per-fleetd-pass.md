---
'plot': patch
---

fleetd's PR pass re-ask now reads the open PR rows that the scan asked in the same process, where that read is no older than the PR pass's beat. It asks the host only for a number the scan's rows do not hold, or whose checks lookup the scan skipped, so one fleetd pass makes one `pr-list --state open --rich` call instead of two.

<!--
plan: docs/plans/2026-12-10-the-board-reads-fleetds-listing.md
bumps:
  skills:
    plot: patch
-->
