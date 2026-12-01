---
'@plot-pm/board': patch
---

The release cell shows one button, "Approve release". A click takes the person hold for the release head, runs the passkey ceremony and approves the release. The hold it takes lasts 120 s, the challenge's lifetime, through a new optional `boundMs` field in `release-hold-person.json`. A cancelled ceremony lifts the hold in the browser, and `POST /api/release-approve` lifts it after every refusal. Neither lifts a hold that the click did not take. `releaseApproveButton` disables the button with the first unmet condition: the origin, the PR reading, CI and review, the hold view's release row, then the passkey. The "Hold merges, I am approving now" and "Lift the hold" buttons are removed. The `plot-ask.mjs release-hold` commands and the hold routes stay.

<!--
plan: docs/plans/2026-12-01-one-button-approves-a-release.md
bumps:
  skills:
    plot: patch
-->
