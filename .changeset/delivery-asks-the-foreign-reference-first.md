---
'plot': patch
---

Delivery asks a slice's cross-repo reference (`→ owner/repo#N`) of the repository it names, and reads this repository's PR index only for a branch with no reference. A MERGED index row under the same head name no longer delivers a plan whose foreign PR is still open.

<!--
plan: docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md
bumps:
  skills:
    plot: patch
-->
