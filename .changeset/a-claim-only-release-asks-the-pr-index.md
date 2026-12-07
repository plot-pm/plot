---
'plot': patch
---

A claim-only release reads the PR index where the host left the answer open: with no host answer an OPEN row, draft included, refuses `pr-open` and a MERGED row refuses `merged`; with a host answer that could not say whether the branch merged, only a MERGED row refuses. fleetd's nothing-done log line carries `via=claim-only` for every release asked on local evidence.

<!--
plan: docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md
bumps:
  skills:
    plot-dispatch: patch
-->
