---
'plot': patch
---

The reconcile scan's stale sprint tally (section 13) and its unplanned-members check now de-duplicate on the whole slug, so an item whose slug is contained in an earlier item's slug (`[nest-a]` after `[nest-a-b]`) is reported and counted in `stale_tally=`.

<!--
plan: docs/plans/2026-12-15-the-stale-tally-compares-whole-slugs.md
-->
