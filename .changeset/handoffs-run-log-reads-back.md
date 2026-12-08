---
'plot': patch
---

The run log reads back every line fleetd and the agent loop write. The decoder accepts a line with an empty `plan`, so a `review-start`, `fixer-start`, `merge` or `ticket-open` line with no plan now starts an idle episode. The writers `review-start`, `fixer-start`, `fixer-end`, `ci-rerun`, `merge`, `merge-hold`, `ticket-open`, `ticket-status` and the loop's `correction` name the plan that names the branch, and keep an empty `plan` where no plan names it or the plans cannot be read. fleetd's dispatch writes one `dispatch` line per branch it marks in flight, in place of one plan-wide line with no branch. After the upgrade, each slice that is still stalled notifies once more, because a line the decoder skipped before now starts a new episode; the extra notifications are bounded by the desks open at the upgrade.

<!--
plan: docs/plans/2026-12-05-handoffs.md
bumps:
  skills:
    plot: patch
-->
