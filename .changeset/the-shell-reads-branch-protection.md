---
'plot': patch
---

The shell transport now answers the default branch's protection read. `plot-host.sh branch-restrictions <branch>` asks GitHub's `GET repos/<slug>/branches/<branch>`, prints `protected` or nothing, and exits 3 where the reply has no boolean `protected`; on Bitbucket it exits 4. A repository with no host token, or with `PLOT_HOST_TRANSPORT=shell`, gets the `State branch` proposal instead of `unverified`. `plot-detect-repo.sh` takes `git_host` from `PLOT_HOST` where origin names no host.

<!--
plan: docs/plans/2027-01-01-a-protected-adoption-opens-a-pr.md
bumps:
  skills:
    plot: patch
-->
