---
'@plot-pm/board': patch
---

The board shows an open pull request whose head is a slice branch where the plan's line for that slice names no PR: the plan card and the slice row read `#N not recorded in the plan`. The domain rule `unrecordedSlicePrs` joins OPEN PR rows to slice branches by head; a MERGED, CLOSED or missing row shows nothing, and a slice that records `→ #N` shows only the recorded PR.

<!--
plan: docs/plans/2026-12-02-an-open-slice-pr-shows-on-the-board.md
bumps:
  skills:
    plot: patch
-->
