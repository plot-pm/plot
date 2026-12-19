---
'@plot-pm/board': patch
---

The board's `/api/board` carries a sprint card for every sprint file in `Planning`, `Committed` or `Active`, each with its state in `phase`, and a `Closed` sprint yields no card. The board reads the sprint files directly under the sprint directory instead of the `active/` index, which keeps meaning Active. The sprint filter, the sprint membership behind the Mine and My-sprint chips, and the chip row's per-sprint chips read Active sprints only, through the domain rule `sprintIsActive`.

<!--
plan: docs/plans/2026-12-19-the-board-shows-a-planned-sprint.md
-->
