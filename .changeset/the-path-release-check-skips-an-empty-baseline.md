---
'plot': patch
---

`node evals/path/release-check.ts` reads the path-skill changes after the newest row set that has no `- Run: failed` line and at least one case measured, and names each newer row set it skips with the reason. A run-wide failure in the path eval opens no fall issue and writes `not confirmed`, and a failed `git log` puts the failure into the issue body instead of losing the recorded row set.

<!--
plan: docs/plans/2026-12-28-the-path-release-check-skips-an-empty-baseline.md
-->
