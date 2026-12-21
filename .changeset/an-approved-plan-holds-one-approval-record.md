---
'plot': patch
---

A plan written from the plan template holds no placeholder `Approved:` or `Started:` line, so an approval leaves exactly one `Approved:` record and a start leaves one `Started:` record per branch. Both the shipped `skills/plot/templates/plan.md` and the project template held `- **Approved:** <date>, <who>, <channel>` and `- **Started:** <date>, <who>, <branch>` inside the `Transition records` comment. A plan copied without that comment kept them as live lines beside the real records, and a reader that took the last `Approved:` line read the placeholder (#4353). The comment now names the records in prose.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot: patch
-->
