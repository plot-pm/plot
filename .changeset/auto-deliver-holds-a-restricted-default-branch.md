---
'plot': patch
---

fleetd no longer auto-delivers to a default branch that restricts pushes or merges while no `State branch` key is declared: it holds the plan, logs one line that names the plan and the `State branch` key, and records no failure. A delivery whose push is refused now removes its `plot/deliver-<slug>` branch with the booking worktree, and its warning says to re-run the command once the push works.

<!--
plan: docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md
bumps:
  skills:
    plot: patch
-->
