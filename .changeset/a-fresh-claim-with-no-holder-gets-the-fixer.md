---
'plot': patch
---

A claimed PR head branch with no worktree on this machine and no registry manifest now reads as owned by nobody, whatever the claim marker's age. The fixer and the review pass act on it once its head is an hour old, instead of waiting up to `Claim stale after` for a desk that does not exist (#3642).

<!--
plan: docs/plans/2026-12-04-a-conflicting-pr-with-no-holder-gets-the-fixer.md
bumps:
  skills:
    plot: patch
-->
