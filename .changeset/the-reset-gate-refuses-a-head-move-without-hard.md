---
'plot': patch
---

The main-checkout gate refuses an unattended agent a `git reset` that moves `HEAD` without `--hard`, `--keep` or `--merge`, `--soft` included, and allows `git reset`, `git reset -q` and `git reset [<commit>] -- <path>`, which move no `HEAD`. A reset operand without `--` reads as a commit. The refusal text and `plot-implement` name `git reset -- <path>` as the form that unstages a file.

<!--
plan: docs/plans/2026-12-08-the-reset-gate-refuses-a-head-move-without-hard.md
bumps:
  skills:
    plot-implement: patch
-->
