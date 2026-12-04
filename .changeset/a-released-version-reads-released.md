---
'@plot-pm/board': patch
---

A release card whose version a `v<version>` tag already carries, with no release PR bound, reads `released <tag> · <date>` instead of offering a disabled Approve release; the Release group's slot shows Book as Released where `releaseUnbooked` names plans for that tag, and no action otherwise. A bound release PR still wins, and an unreadable tag list keeps today's disabled Approve. An owed release's `unbooked` work item no longer counts as a release PR row, so it adds no card titled `Release (version not read)` and no Approve release line to the to-do list.

<!--
plan: docs/plans/2026-12-04-a-released-version-reads-released-on-its-card.md
bumps:
  skills: {}
-->
