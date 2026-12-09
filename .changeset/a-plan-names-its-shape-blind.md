---
'plot': minor
---

`plot-plan-checks.mjs blind` reads a plan on stdin and writes it to stdout without its shape: the shape key lines in `## Status` and the YAML front matter, and every `<!-- shape: X -->` annotation outside inline code on a branch line of `## Slices` or `## Branches`. Every other byte stays, line endings included, and a plan with no shape comes back byte-identical. The domain rule `blindPlanText` reads with the same matchers as `planShape`, and a corpus test asserts that the blind copy of every plan in `docs/plans/` reads shape `NONE`.

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
-->
