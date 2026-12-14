---
'plot': patch
---

Nine shipped helper scripts under `skills/plot/scripts/` move from `.mjs` to `.ts` and run under Node 26's type stripping: `plot-bitbucket-commit-status`, `plot-commit-status`, `plot-detached-run`, `plot-github-app`, `plot-merger-token`, `plot-push-lock`, `plot-push-writer-app`, `plot-quiet-stretch` and `plot-review-writer`. A caller that names one of them by its old `.mjs` path must use the `.ts` name. The generated bundles under `skills/plot/scripts/board/` keep their `.mjs` names.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: patch
-->
