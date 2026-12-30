---
'plot': patch
---

A release run no longer re-indents the old comment blocks in the changelogs. Changesets runs no prettier pass, `scripts/tidy-changelog-head.ts` tidies only the new section, and the 26 comment blocks that had drifted up to 118 spaces deep sit at their list item's indent again.

<!--
plan: docs/plans/2026-12-29-a-release-keeps-old-changelog-lines.md
-->
