---
'plot': patch
---

On Bitbucket with no readable Jenkins, `plot-host.sh pr-list --rich` and `pr-state --with-checks` read each open PR's checks from its head commit's build statuses: any `FAILED` reads failing and names the key in `failing_checks`, else any `INPROGRESS` reads pending, else all `SUCCESSFUL` reads green. A pass reads at most five heads; a row past the cap reads `unknown` with `checksLookup: skipped`, and a failed read reads `unknown` with `checksLookup: broken`.

<!--
plan: docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md
bumps:
  skills:
    plot: patch
-->
