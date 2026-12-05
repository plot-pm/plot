---
'@plot-pm/board': patch
---

«Mine» now filters the plan rows of the Release delivery section and of the My sprint scope: in Mine mode the board hides a plan that another person owns, and in strict mode it also hides a plan with no known Owner. An Assignee spelling that the `People` directory does not declare counts as an unknown Owner, as it does in the You and Work items sections. A block left with no plan disappears, the header counts only the shown plans, and the Mine chip and the strict control count the hidden plans.

<!--
plan: docs/plans/2026-12-05-mine-filters-release-delivery.md
-->
