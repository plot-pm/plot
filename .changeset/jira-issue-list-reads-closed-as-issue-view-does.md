---
'plot': patch
---

The Jira `issue-list` arm reads a ticket as closed by the `issue-view` rule: `statusCategory.key` is `done` or a resolution is set. A done ticket on a localised instance (German `Fertig`) now prints `statusCategory: "Done"` and, on a changed read, carries `closedAt`, so the changed-issue fold drops it from the open set. A resolved ticket under a To Do or In Progress category also prints `Done`. Every Jira issue read asks the `resolution` field.

<!--
plan: docs/plans/2026-12-08-jira-issue-list-reads-closed-as-issue-view-does.md
bumps:
  skills:
    plot: patch
-->
