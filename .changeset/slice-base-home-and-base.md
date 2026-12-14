---
'plot': minor
---

A plan's `## Status` section may declare `- **Base:** <branch>`, and `PlanRecord` carries it as `base`. `sliceBaseOf` answers a plan's home and its slice base as two values, and a declared base whose `origin/<base>` ref reads absent or unknown holds the slice as `base-unreadable`. `wrongCut`, `recordedBaseOf`, `baseHoldReading` and the `readSliceBase` reader are added, and no caller reads them yet, so a plan without `Base:` behaves as before (#4216).

<!--
plan: docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md
bumps:
  skills:
    plot: minor
-->
