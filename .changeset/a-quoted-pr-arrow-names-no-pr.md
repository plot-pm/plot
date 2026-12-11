---
'plot': patch
---

A PR arrow quoted inside an HTML comment or a code span on a slice line names no PR. `branchClaims`, `recordedPrNumbers`, `annotateSlicePr` and `plot-plan-meta.sh` read the line through one mask, so `/plot-deliver` no longer asks the host about a `→ owner/repo#N` that a `<!-- tests: … -->` comment only quotes, and refuses a delivered plan for it.

<!--
plan: docs/plans/2026-12-11-a-quoted-pr-arrow-names-no-pr.md
bumps:
  skills:
    plot: patch
-->
