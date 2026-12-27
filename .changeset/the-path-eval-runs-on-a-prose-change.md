---
'plot': patch
---

The path eval records its pass rates: `node evals/path/record.ts` runs every path case three times, reruns a falling case five times, appends a row set to `evals/path-results.md` and opens an issue for a confirmed fall. `node evals/path/release-check.ts` names each path skill changed since the last row set, and `/plot-release` and `RELEASING.md` name it.

<!--
plan: docs/plans/2026-12-21-the-path-is-evaluated.md
bumps:
  skills:
    plot-release: patch
-->
