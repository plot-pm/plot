---
'plot': minor
---

`/challenge-the-plan` runs a "Shape and slices" panel juror first in every round on both engines, as its own `/plot-panel` call with prefix `shape-r<N>-` over a copy of the plan without its shape. The juror checks the `### Kept behaviour` list against the code and records its shape letter beside the author's; the caller writes `Cited original:` and `Cost:` in `shape-r<N>-panel.md`. A refused shape juror is recorded and the round continues, the call records no round, and nothing acts on the two letters. The `feature-shapes` skill names the lens as the hook that records the juror's letter.

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
bumps:
  skills:
    challenge-the-plan: minor
    feature-shapes: patch
-->
