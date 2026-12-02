---
'@plot-pm/board': minor
---

Where `Plan source` is declared, the board lists the planning clone's plans beside this repository's own, with and without fleetd, and reads the clone offline only. A card for a clone plan shows `in <owner/repo>` from the new card fact `ownership.planningRepo`; an own plan's card and a board with no key carry no such field. A slice of another repository reads `foreign` with the repository named, and its Start work stays listed but disabled with the domain's reason `not startable here: it lives in <owner/repo>`. A Plan source that does not read lists no plan and shows the clone sentence in a banner, with no fall-back to `docs/plans/`.

<!--
plan: docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md
-->
