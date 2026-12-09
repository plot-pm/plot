---
'plot': minor
---

`plot-sprint-member.mjs admit <sprint> <slug> --pr <n>` adds an Approved plan that fixes a same-sprint finding to the running sprint's Should tier. It is the one sprint write that runs under `PLOT_UNATTENDED=1`, behind the `Auto-admit` switch. The domain rule `admitByCycle` decides the admission, and the verb pushes it to the default branch from a disposable booking worktree under the push lock.

<!--
plan: docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md
bumps:
  skills:
    plot-sprint: minor
-->
