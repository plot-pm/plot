---
'plot': patch
'@plot-pm/board': patch
---

A release finish shows what it left. After *Book as Released*, the board prints the booked plans followed by the finish's notes, and for `already-released` the finish's detail, which names the unfinished Must plans that hold the sprint open. The release-finish record keeps the notes of an `already-released` finish. `releaseUnbooked` names the held sprint and its unfinished Musts as `sprintHeld`, the `release unbooked` finding carries them as `; sprint <slug> held open by unfinished Must: <slugs>`, and the `unbooked` row reads `sprint <slug> held open`. Where no plan is owed and Must plans hold the sprint, *Book as Released* is disabled with the reason `sprint <slug> held open by unfinished Must: <slugs>; close it with /plot-sprint close`.

<!--
plan: docs/plans/2026-12-05-a-release-finish-books-what-shipped.md
bumps:
  skills:
    plot-release: patch
-->
