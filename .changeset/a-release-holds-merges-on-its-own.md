---
'plot': patch
---

fleetd holds merges into the default branch for a release PR on its own when `Release hold: auto` is set: from green CI on the release head, while a review can start and the PR waits for approval, for at most `Checks wait` per release PR. The key reads `off` by default, and a person's hold or lift on the board still decides first.

<!--
plan: docs/plans/2026-11-27-a-release-holds-merges-while-it-waits.md
bumps:
  skills:
    plot: patch
-->
