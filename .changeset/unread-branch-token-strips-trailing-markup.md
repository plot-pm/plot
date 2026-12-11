---
'plot': patch
---

Section 24c of `/plot-reconcile` now strips trailing punctuation and markup from a branch token before it reads the token, so `bug/foo.`, `**bug/foo**`, `"bug/foo"` and `«bug/ch»` each report `bug/foo` or `bug/ch`. The section reads every branch token on an item and reports the first one that no claim reads under the key (repository, branch). An item whose every token is claimed is silent, and a claim anywhere in the plan counts. The section documents `<!-- moved -->` beside `<!-- deferred: … -->`.

<!--
plan: docs/plans/2026-12-10-unread-branch-token-strips-trailing-markup.md
bumps:
  skills:
    plot-reconcile: patch
-->
