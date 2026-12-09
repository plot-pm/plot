---
'plot': patch
---

With `Auto-admit` on, fleetd's admission pass runs `admit` for at most one Approved plan per pass whose `Issue:` names a ticket in this machine's ticket records, routed `same-sprint` on every head, and which no line of the Active sprint holds. An admission writes one `route` run-log line, and a refusal writes one `admit` run-log line per plan and reason, so a restart with the same run log writes no second line.

<!--
plan: docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md
bumps:
  skills:
    plot: patch
-->
