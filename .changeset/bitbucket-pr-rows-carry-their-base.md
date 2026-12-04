---
'plot': patch
---

A Bitbucket PR row keeps its base branch in `pr-list --rich` and in the PR index, so fleetd reviews and fixes a Bitbucket slice PR. The review and fixer passes log one `fleetd.log` line with the count of open PRs they drop as `base-unread`. `PR_INDEX_VERSION` moves to 9, so the next PR beat rewrites the index from a full read.

<!--
plan: docs/plans/2026-12-03-the-fleet-reviews-a-bitbucket-pull-request.md
bumps:
  skills:
    plot: patch
-->
