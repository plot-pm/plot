---
'plot': patch
---

The run log gains two steps, `route` and `person`: `routeOutcome` decodes a `route` line's outcome `<route> <severity>[ <key>][ by fixer]: <reason>` and refuses a HIGH `drop`, an unknown route and an `unrouted` line with a key; `personOutcome` decodes a `person` line's outcome `<act>: <detail>`. Each has an encoder that writes what its decoder reads.

<!--
plan: docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md
bumps:
  skills:
    plot: patch
-->
