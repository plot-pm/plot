---
"plot": patch
---

fleetd's hand-over queue reads a slice's brief at the ref `plot-dispatch` reads it at: the `State branch` tip where that ref holds the brief, `origin/<sprint branch>` for a sprint slice, and `origin/<default>` otherwise. A slice whose brief only the state branch holds is now handed over instead of held as `no-brief`, and `plot-fleet --once` names the ref and path under `no-brief`.

<!--
plan: docs/plans/2026-12-11-the-queue-reads-a-brief-from-the-state-branch.md
bumps:
  skills:
    plot-fleet: patch
    plot-dispatch: patch
-->
