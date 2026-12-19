---
'@plot-pm/board': patch
---

The board shows a card for a plan that only a local branch under the configured prefixes carries, and marks it not pushed. A local branch equal to its remote yields one card read at the remote tip; a local branch ahead of its remote yields one card read at the local tip. The domain rule `cardBranchTips` selects the tip, and the branch-plan cache and the plan-estate key both include the local tips. `readEstate` and the shared `readBranchPlans` still read origin refs only.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
-->
