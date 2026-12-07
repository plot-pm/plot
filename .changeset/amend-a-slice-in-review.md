---
'plot': minor
---

`plot-amend-command.mjs <branch> <instruction | ->` starts one new agent on a slice whose pull request is open, with a person's instruction in a continuation file that opens with `<!-- plot:amendment -->`. It refuses an unattended caller, a slice with no PR or a merged, closed or unanswerable one, a `PLOT-BLOCKED` marker, a fixer in flight and a live loop working a turn, and it records the PR head, the pid and `pidStartedAt` in the branch's amendment record.

<!--
plan: docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md
bumps:
  skills:
    plot: minor
-->
