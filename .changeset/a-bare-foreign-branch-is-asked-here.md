---
'plot': patch
---

The plan template, `/plot` and `/plot-idea` now state that a foreign branch with no `→ owner/repo#N` reference is checked against this repository's host, and tell the author to add the reference as soon as the foreign PR opens. They no longer tell the author to write the branch bare before the foreign PR exists.

<!--
plan: docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md
bumps:
  skills:
    plot: patch
    plot-idea: patch
-->
