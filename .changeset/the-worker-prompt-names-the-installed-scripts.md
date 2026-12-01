---
"plot": patch
---

The shipped worker prompt names `plot-open-pr.sh` and `plot-local-checks.mjs` from `$PLOT_SCRIPT_DIR`, so a dispatched agent in an adopting repository gets absolute paths that exist. The worker loop sets `PLOT_SCRIPT_DIR` for the prompt where the caller did not, and `plot-install-prompt.sh` reports a `.plot/worker-prompt.sh` that names `skills/plot/scripts/` as `stale` where that path is absent.

<!--
plan: docs/plans/2026-11-30-the-skills-name-script-paths-that-exist.md
bumps:
  skills:
    plot: patch
-->
