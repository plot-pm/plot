---
'plot': patch
---

The plan walk reads the PR index's settled merged rows for every slice branch and prerequisite before the listing or the host, so a merged slice no longer reads `unknown` after a board restart while the host is throttled. A branch with a remote ref settles only where its tip is the merged row's head commit. A new foreign PR store, `.plot/state/index/foreign-prs.json`, keeps the merged foreign PRs a live plan names across restarts; the reader-lock holder's PR pass writes it, and the walk reads it before it asks a foreign host. The board's display scan now reads both stores.

<!--
plan: docs/plans/2026-11-28-a-merged-slice-reads-the-store-first.md
bumps:
  skills:
    plot: patch
-->
