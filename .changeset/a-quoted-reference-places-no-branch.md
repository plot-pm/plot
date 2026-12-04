---
'plot': patch
---

A slice line that quotes a cross-repository reference inside an HTML comment or a code span now stays native: `sliceForeignRepo` and `sliceForeignReference` read `→ owner/repo#N` only from the line's text outside comments and code spans.

<!--
plan: docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md
bumps:
  skills:
    plot: patch
-->
