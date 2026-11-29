---
'plot': patch
---

A new gate, `scripts/check-step-bounds.sh`, refuses a CI step whose own `timeout-minutes` times 60 is below the `bounded.sh` bound it calls, directly or through a root `package.json` script. It runs in the `gates` job and in `Local checks`.

<!--
plan: docs/plans/2026-11-29-the-helper-contracts-fit-their-limit.md
bumps:
  skills:
    plot: patch
-->
