---
'plot': patch
---

The main-checkout gate refuses an unattended agent a `git reset` that moves `HEAD` without `--hard`, `--keep` or `--merge`, `--soft` included, and a reset whose commit comes from a command substitution. It allows `git reset`, `git reset -q`, `git reset [<commit>] -- <path>` and `git reset <commit> <path>`, which move no `HEAD`. A single reset operand without `--` reads as a commit. The refusal a main-checkout writer reads opens with the reset rather than with the wrong checkout, and the refusal text and `plot-implement` name `git reset -- <path>` as the form that unstages a file.

<!--
plan: docs/plans/2026-12-08-the-reset-gate-refuses-a-head-move-without-hard.md
bumps:
  skills:
    plot-implement: patch
-->
