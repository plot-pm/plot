---
'plot': minor
---

`plot-plan-checks.mjs duplicate-builds` reads `plot-plan-meta.sh` JSONL on stdin and prints one tab-separated line per `builds:` name that two or more slices of one plan share: the plan file, the name and every branch that shares it. The domain rule `duplicateBuilds` compares the text before the first comma, trimmed and case-sensitive. A record with an `error` key prints `error` and its file on stderr; a line that is not JSON exits 2.

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
-->
