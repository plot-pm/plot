---
'plot': minor
---

With `Auto-admit` on, fleetd plans a ticket whose every covered head is routed `same-sprint`: it writes a start record at `.plot/state/ticket-plans/<key>.json`, then starts the `Idea command` once, in its own worktree, with `Type: bug` and the ticket's `Issue:` in the tracker's own spelling. A run that ends, or a record with no pid after 10 minutes, settles `plan-written` where a plan on `origin/<default>`, an `origin/idea/*` ref or an open PR head names the ticket, and otherwise writes one `nobody` line with the cause `ticket-plan-missing` on the finding's PR.

<!--
plan: docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md
bumps:
  skills:
    plot: minor
-->
