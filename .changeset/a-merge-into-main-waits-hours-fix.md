---
'@plot-pm/board': patch
---

`plot-ask.mjs merge` and the release approval now pass Plot's own path set to `mergeAt`, as fleetd's merge arm does. A person's merge into `main` now passes where every commit between the settled commit and the tip changes only plan, sprint, brief or generated bundle paths. A tip past a code commit, a line longer than five commits, and a red settled reading still refuse.

<!--
plan: docs/plans/2026-11-30-a-merge-into-main-waits-hours.md
bumps:
  skills:
    plot: patch
-->
