---
'plot': patch
---

The `brief-push` gate reads the branch each `git push` writes in that push's own directory (`cd`, `pushd`, `-C`), refuses a bare push whose directory the command does not name, skips the value of `-o`, `--push-option`, `--repo`, `--receive-pack` and `--exec`, and gates a `--brief-only` run that names no brief branch: only a push of the default branch passes there, and every push refuses where the default branch does not read.

<!--
plan: docs/plans/2026-12-08-the-brief-push-gate-reads-each-push-where-it-runs.md
bumps:
  skills:
    plot-implement: patch
-->
