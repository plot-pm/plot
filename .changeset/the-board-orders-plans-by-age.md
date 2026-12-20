---
'@plot-pm/board': patch
---

Plan columns and story lanes order their rows by age, newest first, as the ticket lanes do (#4251). A plan's age is the `YYYY-MM-DD` prefix of its file name, which the plan card carries as `created`; a story's age is its `created` date. The domain rule `rowOrderDate` picks each row's date, and a row with no date sorts last. The plan card keeps `phaseDate`, and no column sorts by it.

<!--
plan: docs/plans/2026-12-20-the-board-sorts-and-tiers-its-rows.md
-->
