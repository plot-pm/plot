---
'@plot-pm/board': patch
---

The worker-log wheel test runs at a 1280×1400 viewport, so the Fleet row's menu button stays inside it, and a menu click that fails within 5 s names the button's bounding box, `scrollY` and the viewport.

<!--
plan: docs/plans/2026-12-04-the-flaky-tests-depend-on-nothing-shared.md
bumps:
  skills: {}
-->
