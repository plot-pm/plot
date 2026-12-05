---
'plot': patch
---

`plot-undeliver.sh` moves the plan's index entry in the directories `Active index` and `Delivered index` name, exits 1 and writes nothing when it cannot read the plan's branches, and refuses a `--why` that holds a line break or a tab.

<!--
plan: docs/plans/2026-12-05-plot-undeliver-reads-the-config.md
bumps:
  skills:
    plot: patch
-->
