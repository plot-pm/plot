---
'plot': patch
---

The in-process Bitbucket PR listing reads build statuses, as `plot-host.sh pr-list --rich` does, so a repository with a Bitbucket API credential and no `CI` key reads checks rather than `unknown`. `pr-list --rich` no longer waits on an open stdin.

<!--
plan: docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md
-->
