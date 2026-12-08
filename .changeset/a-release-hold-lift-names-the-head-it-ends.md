---
"plot": patch
---

`release-hold-lift <sha>` and `POST /api/release-hold-lift` lift fleetd's automatic release hold, or a person hold taken on an earlier head of the release PR, and write the lift with the matched source's full head; a person record that names an older release PR, an expired hold or an earlier lift refuses nothing by itself. `release-hold <sha>` and `release-hold-lift <sha>` refuse `index-behind`, naming both heads, where the caller names the release branch's tip that the PR index has not read yet.

<!--
plan: docs/plans/2026-12-08-a-release-hold-lift-names-the-head-it-ends.md
bumps:
  skills:
    plot: patch
-->
