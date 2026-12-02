---
'plot': patch
---

The Delivery tab elides a long branch or plan name in the middle and keeps its prefix and its end, with the whole name as the tooltip and the link target: the Fleet row's branch and plan lines at 32 characters, and the Work items branch chip at 24. The Fleet grid gives Agent a fixed 9rem and Acting on `minmax(0,2fr)`, the Work items chip does not shrink, so the item name gives way first, and the plan column keeps a 6rem floor (#3839).

<!--
plan: docs/plans/2026-12-02-the-delivery-tab-names-the-branch-an-agent-works-on.md
bumps:
  skills:
    plot: patch
-->
