---
'plot': patch
---

`plot-deliver.mjs --release <version> <slug>` resolves the release tag from the plan text on the booking's cut of the default branch, not from the caller's checkout. A stale clone whose plan names fewer `→ #N` annotations than the default branch's plan no longer books a release whose tag misses a PR: the booking refuses with `releaseTag`'s detail and writes nothing (#4328).

<!--
plan: docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md
bumps:
  skills:
    plot-deliver: patch
-->
