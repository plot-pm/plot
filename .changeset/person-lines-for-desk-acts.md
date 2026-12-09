---
'plot': patch
---

A landed `continue`, `restart`, `amend`, `pr-hold`, `edit-hold` and `release-hold` now append one `person` line to the run log, through the board route and the board-free command alike. A refused or unattended act appends none, and a failed append leaves the act's result unchanged and prints one line on stderr.

<!--
plan: docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md
bumps:
  skills:
    plot: patch
-->
