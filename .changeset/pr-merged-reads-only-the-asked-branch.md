---
'plot': patch
---

`plot-host.sh pr-merged` on GitHub answers `unknown` where the host ignores the `head=` filter and returns PRs of another branch, instead of paging every PR of the repository and answering `merged` from them; `pr-merge-commit`, `pr-merge-dest` and `pr-merged-heads` exit 3 in the same case.

<!--
plan: docs/plans/2026-12-19-pr-merged-reads-only-the-asked-branch.md
bumps:
  skills:
    plot: patch
-->
