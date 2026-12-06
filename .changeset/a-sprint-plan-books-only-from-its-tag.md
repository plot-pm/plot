---
'plot': patch
---

A release finish books a Delivered sprint plan only where its slices first shipped in the release's tag. A sprint plan with a slice after the tag, or no slice in the tag, is not booked and is named in the note `in the sprint and not in the tag: <slug> (<reason>)`. A sprint plan with no merge subject, a slice in another repository or no slice that is not deferred books on membership, marked `sprint, unproven by the tag`. `releaseUnbooked` reads the same narrowed set.

<!--
plan: docs/plans/2026-12-05-a-release-finish-books-what-shipped.md
bumps:
  skills:
    plot-release: patch
-->
