---
'plot': patch
---

The host adapter reads the empty `mergedAt` that `plot-host.sh pr-state` prints for an open pull request as not merged. Before, `prOf` kept `""`, every reader that tests `mergedAt !== null` read an open PR as merged, and `amend` refused every open GitHub PR as `pr-merged`.

<!--
bumps:
  skills:
    plot: patch
-->
