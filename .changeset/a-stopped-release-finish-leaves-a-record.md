---
'@plot-pm/board': patch
---

A release finish that refuses `unaskable`, `default-branch-unfetched` or `version-unread`, or throws after a passkey merge, now leaves a record at `.plot/state/release-finish/pr-<n>.json` under the release PR's number, with the reason `finish-threw` and the message as detail for a throw. The unbooked release row shows that record's reason where no version record exists; it names the release PR from the merge subject of the commit the version tag resolves to. A version record still wins where both exist.

<!--
plan: docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md
bumps:
  skills: {}
-->
