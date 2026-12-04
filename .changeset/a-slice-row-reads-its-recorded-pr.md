---
'@plot-pm/board': patch
---

A plan card's unrecorded-PR reading takes the PR numbers a slice line records from the line itself, through the new domain rule `sliceRecordedPrs`, and no longer from the PR index's head match. A Delivery Work items row whose slice line records PR #N while no PR row exists shows `PR #N recorded`, linked to that PR. A row with no recorded PR and no PR row shows `PR unread`, because the board carries no reading that the PR listing was read whole; `no PR yet` remains for that reading. No host call is added.

<!--
plan: docs/plans/2026-12-04-a-recorded-slice-pr-reaches-the-index-in-one-pass.md
bumps:
  skills:
    plot: patch
-->
