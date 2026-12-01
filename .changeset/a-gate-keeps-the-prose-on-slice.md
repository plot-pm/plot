---
'plot': patch
---

`scripts/check-prose-says-slice.sh` refuses `wave`, matched as a case-insensitive substring, in the two plan templates and every `skills/*/SKILL.md`, frontmatter included. An inline code span, a fenced block and a line carrying `<!-- cohort -->` are exempt. The gate names `file:line` for each offender, fails on a missing scanned file, and runs in `Local checks` and CI.

<!--
plan: docs/plans/2026-11-30-the-shipped-prose-says-slice.md
bumps:
  skills:
    plot: patch
-->
