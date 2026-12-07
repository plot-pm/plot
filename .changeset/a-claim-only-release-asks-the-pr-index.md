---
'plot': patch
---

fleetd no longer releases a claim whose branch the PR index records as open or merged while the host cannot be asked: a claim-only release refuses `pr-open` for an indexed OPEN row and `merged` for an indexed MERGED row, naming the indexed PR, and the release summary names `via=claim-only`.

<!--
plan: docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md
bumps:
  skills:
    plot-dispatch: patch
-->
