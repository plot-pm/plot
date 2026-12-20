---
'plot': patch
---

`docs/internal/docs-map.md` lists every reader-facing documentation file with its audience and its one topic, and names the overlaps the later docs slices merge. `test/reconcile/docs-map.test.ts` fails on a reader-facing file the map does not name, on a map row whose file is absent, on raw HTML or front matter in a reader-facing file, and on an absolute link in one.

<!--
plan: docs/plans/2026-12-19-the-docs-say-each-thing-once.md
-->
