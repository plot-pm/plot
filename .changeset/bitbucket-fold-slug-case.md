---
'plot': patch
---

On Bitbucket, `plot-host.sh pr-state` and `pr-list --rich` with `--repo` compare the `--repo` slug and the clone's `origin` slug in lower case, so a slug that differs only in letter case folds `mergeable` from the local clone instead of reading `unknown`.

<!--
plan: docs/plans/2026-12-05-the-bitbucket-fold-compares-slugs-in-any-case.md
bumps:
  skills:
    plot: patch
-->
