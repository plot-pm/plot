# One button approves a release

> The board's release cell shows one button, "Approve release": it is disabled with the first missing condition, and a click takes the person hold, runs the passkey ceremony and approves, and lifts the hold itself when the ceremony is cancelled or fails.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** fleet-runs-safely-alone
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3800 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/one-button-approves-a-release`
- **Started:** 2026-12-01, Jan Wloka, `bug/the-release-cell-keeps-its-text-readable`
- **Delivered:** 2026-12-01
- **Released:** 2026-12-01, v2.39.0

## Changelog

- The release cell shows one button, "Approve release". A click holds merges into the default branch, asks for the passkey and approves the release; a cancelled or failed passkey lifts the hold and shows the reason. "Hold merges, I am approving now" and "Lift the hold" leave the board.
- The release cell keeps the version and the reason readable: the cell has a minimum width, the button sits under the title, and the reason is the button's disabled reason.

<!-- Board impact: the release cell loses two buttons and changes its layout; the routes stay. No change to the plan format, the template, the helper scripts or the docs/plans layout. -->

## Motivation

Operator report, 2026-11-30, with a screenshot: the header release cell shows "Approve release" (disabled, dashed), "Hold merges, I am approving now" (primary) and "Lift the hold" (disabled) beside the release title. The slot column (`delivery-header.css:81-90`, `grid-template-columns: minmax(0, 1fr) auto`) takes the width of the three buttons, so the version reads "2…" and the status line "The merge reading for this release is missing." (`RELEASE_READING_MISSING`, `release-card.ts:41`) wraps one word per line. The YOU column shows "Approve release 2.39.0 · Register a passkey in Settings first".

The predecessors: `a-release-holds-merges-while-it-waits` added the person hold, its two buttons (`ReleaseHold.tsx`), `POST /api/release-hold`, `POST /api/release-hold-lift` and `plot-ask.mjs release-hold`/`release-hold-lift` (`packages/board/src/server/entry/main.ts:359`). `a-remote-board-names-its-passkey-limit` made `passkeyOriginReason` (`release-hold-person.ts:126`) the one origin reason for both buttons.

Hold readiness does not equal approval readiness, even without the passkey. `releaseHoldable` (`release-prepare.ts:317`) accepts a review that is absent or `pending` on the head (`:329-333`); `releaseApprovable` (`release-approvable.ts:71`, `reviewReason` `:40-50`) needs a trusted `success` on the head. `releaseHoldable` refuses a row into another base (`:324`) and a foreign release head (`:334`); `releaseApprovable` reads neither. `releaseHoldButton` also refuses while a hold holds (`release-hold-person.ts:233`). So on a green, unreviewed head the board offers a hold and refuses the approval, and the two buttons disagree.

## Design

### Approach

- **One domain property.** `releaseApproveButton(origin, passkey, reading, holdView)` answers `enabled`, or `disabled` with the first unmet condition in this order: the origin (`passkeyOriginReason`, with the local route), the release reading, `releaseApprovable`'s PR, CI and review conditions, `releaseHoldable`'s base and foreign-head conditions, then the passkey registration. `releaseStatusLine` (`release-group.ts:211`) takes its button from it, and `releaseHoldButton` and `releaseLiftButton` have no board caller left.
- **The click sequence.** The click posts `POST /api/release-hold` for the row's head, runs the passkey ceremony, and posts `POST /api/release-approve`. A hold refused as `already-held` (a hold from `plot-ask.mjs` or another tab) continues the sequence and the button lifts nothing it did not take. Any other hold refusal ends the click with its reason and starts no ceremony.
- **The lift on a failed ceremony.** The browser posts `POST /api/release-hold-lift` for the held head when `navigator.credentials.get` is cancelled or throws, before it shows the reason. `/api/release-approve` lifts the hold it names in the same handler on every refusal after the hold (`person-unproven`, `passkey-refused`, `challenge-expired`, `head-moved`, `review-missing`), so a refused approval never leaves a hold behind. A merged release ends the hold through `RELEASE_HOLD_ENDING_STAGES`, unchanged.
- **The bound covers a lost board or tab.** When the board process or the tab dies between the hold and the lift, nothing posts the lift, and `releasePersonHold`'s bound ends the hold (`[question-button-bound]`).
- **Off the board, unchanged.** The automatic hold behind `Release hold: auto`, the two routes and the `plot-ask.mjs` commands stay (`[question-commands-stay]`).
- **The cell layout.** The release cell gets a minimum width, the button moves under the title, and the status line stops repeating the button's reason; the reason is the button's `title` and its visible disabled caption.

### Open Questions

- [ ] `[question-button-bound]` Does a hold that the button takes keep `Checks wait` as its bound? Recommended: no. The button takes the hold only when the approval is ready, so the hold covers the ceremony alone; record the bound as the challenge's life, `CHALLENGE_TTL_MS` (`passkey-challenges.ts:4`, 120 s), in a new record field, so a lost tab holds merges for at most 120 s.
- [ ] `[question-commands-stay]` Do `plot-ask.mjs release-hold` and `release-hold-lift` stay? Recommended: yes. They are the one way to hold merges for a release that waits on its review, which the single button no longer offers, and the controller gate already refuses them unattended.
- [ ] `[question-hold-readiness]` Does the hold's readiness change? Recommended: no. `releaseHoldable` stays as it is for the commands and the automatic hold; the button reads the stricter union above.

## Slices

### One button

- `bug/one-button-approves-a-release` — `releaseApproveButton` as the release cell's one button state and reason; the click sequence hold → passkey → approve with the lift on cancel or failure, in the browser and in `/api/release-approve`; `ReleaseHold.tsx` leaves the board <!-- builds: releaseApproveButton, the single-button click sequence with its automatic lift --> <!-- tests: a unit test per state: off-origin disabled with the local route, no reading, not open, CI pending, review absent, review pending, base not the default branch, foreign head, passkey pending, no passkey registered, enabled; the click order hold, challenge, approve; a cancelled ceremony posts the lift and shows the reason; a passkey-refused or head-moved approval leaves no hold in release-hold-person.json; an already-held hold continues and is not lifted by the button; a merged release ends the hold; one browser test that the cell shows "Approve release" and neither "Hold merges, I am approving now" nor "Lift the hold" --> → #3802

### Readable cell

- `bug/the-release-cell-keeps-its-text-readable` — the header release cell's minimum width, the button under the title, and the reason as the button's disabled reason <!-- waits: bug/one-button-approves-a-release --> <!-- builds: the release cell layout --> <!-- tests: one browser test at the viewport width of the operator's 2026-11-30 screenshot that the version is not truncated and the reason does not wrap one word per line --> → #3804

## Notes

Created on 2026-12-01 from the operator's report of 2026-11-30, for the sprint fleet-runs-safely-alone.
