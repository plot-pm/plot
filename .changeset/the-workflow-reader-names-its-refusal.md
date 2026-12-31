---
'plot': patch
---

Where `plot-ask.mjs merge` refuses a PR with no checks and the read of the CI workflow files on the default branch failed, the refusal now names why that read failed, for example a failed `git fetch`, a failed tree read or a branch name that is not a ref name. A default-branch name that holds `*` or another character git refuses in a ref name is refused before any fetch, so it never becomes a glob refspec.

<!--
plan: docs/plans/2026-12-31-the-workflow-reader-names-its-refusal.md
bumps:
  skills:
    plot: patch
-->
