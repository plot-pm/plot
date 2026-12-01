## Implementation brief — one-button-approves-a-release (wave 1: One button)

- **Plan (canonical):** docs/plans/2026-12-01-one-button-approves-a-release.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3800 merged
- **Branch:** `bug/one-button-approves-a-release` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review on)

`bug/the-release-cell-keeps-its-text-readable` (wave 2, the cell layout) waits on this branch. Do not touch `delivery-header.css` or the cell's layout here.

### What to build

The release cell shows three buttons — "Approve release", "Hold merges, I am approving now", "Lift the hold" (`ReleaseGroup.tsx:105-106`). On a green, unreviewed head the hold button is enabled and the approval is refused, because `releaseHoldable` (`release-prepare.ts:317`) accepts a review that is absent or `pending` and `releaseApprovable` (`release-approvable.ts:71`) needs a trusted `success`. The operator report of 2026-11-30 shows the three buttons widening the slot until the version reads "2…".

Build one button on top of what exists:

1. **`releaseApproveButton(origin, passkey, reading, holdView)`** in `packages/domain/src/rules/` (arrow function, factual TSDoc). It returns `enabled`, or `disabled` with the first unmet condition, in this order: origin (`passkeyOriginReason`, with the local route), release reading, `releaseApprovable`'s PR, CI and review conditions, `releaseHoldable`'s base and foreign-head conditions, then passkey registration. It composes the existing functions; it writes no second copy of their wording. `releaseStatusLine` (`release-group.ts:211`) takes its button from it.
2. **The click sequence** in the browser (`ReleaseApprove.tsx` and `lib/release-approve.ts`): `POST /api/release-hold` for the row's head, then the passkey ceremony (`challenge` + `assertWith`), then `POST /api/release-approve`.
3. **The lift.** The browser posts `POST /api/release-hold-lift` for the held head when `navigator.credentials.get` is cancelled or throws, before it shows the reason. The `/api/release-approve` handler (`packages/board/src/server/passkey.ts`, `handleReleaseApprove`) lifts the hold it names in the same handler on every refusal after the hold: `person-unproven`, `passkey-refused`, `challenge-expired`, `head-moved`, `review-missing`.
4. **`ReleaseHold.tsx` leaves the board**, with its caller at `ReleaseGroup.tsx:106`. `releaseHoldButton` and `releaseLiftButton` have no board caller afterwards; delete them and their tests unless a non-board caller exists (grep first).

### Settled decisions — do not re-derive

- **`already-held` continues the sequence.** A hold from `plot-ask.mjs` or another tab means the person already took it. The button proceeds to the ceremony and does not lift a hold it did not take. Any other hold refusal ends the click with its reason and starts no ceremony. Alternative rejected: lift on `already-held` — it would end a hold a person placed on purpose.
- **The button reads the stricter union.** `releaseHoldable` is unchanged (`[question-hold-readiness]`): the commands and the automatic hold keep their rule. Alternative rejected: loosen `releaseApprovable` — the server re-reads the head and `plot/review` and refuses `review-missing`, so a looser button only moves the refusal after the ceremony.
- **The bound.** The plan recommends a hold taken by the button ends at `CHALLENGE_TTL_MS` (`passkey-challenges.ts:4`, 120 s) through a new record field, so a lost tab holds merges for at most 120 s (`[question-button-bound]`). Read the plan's Open Questions: if they are still unchecked at the commit `ec284a4eb`, implement the recommendation and say so in the PR body; do not keep `Checks wait` for button holds.
- **The commands stay.** `plot-ask.mjs release-hold` and `release-hold-lift`, both routes, and `Release hold: auto` are untouched (`[question-commands-stay]`). The controller gate still refuses the routes from a shell.
- **Invariants carried over.** The hold file holds a person's act and no verdict (`release-hold-person.json`). A merged release ends the hold through `RELEASE_HOLD_ENDING_STAGES`, unchanged. Absent is not false: an unread view disables the button with the reason `the board has not read the release hold yet`; it never enables it. No hidden UI: the button always shows and a disabled state names the missing criterion.

### Done when

The plan's `## Slices` `<!-- tests: -->` list for this branch is the specification. The assertions a naive implementation passes without:

- **One unit test per disabled state, in order** (off-origin with the local route, no reading, not open, CI pending, review absent, review pending, base not the default branch, foreign head, passkey pending, no passkey registered, enabled). A test with two unmet conditions at once catches a wrong order.
- **Click order hold → challenge → approve**, asserted on the recorded call sequence, not on the final message.
- **A cancelled ceremony posts the lift** and shows the reason; **a `passkey-refused` and a `head-moved` approval leave no hold** in `release-hold-person.json` — read the file, not the response.
- **`already-held` continues and the button posts no lift.**
- **A merged release ends the hold.**
- **One browser test** that the cell shows "Approve release" and neither "Hold merges, I am approving now" nor "Lift the hold". `packages/board/test/integration/release-hold.browser.test.ts` tests the old buttons: rewrite it, do not delete the coverage.

Plus: a changeset for `@plot-pm/board` (description first, `bumps:` block last; `./scripts/check-changeset-packages.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI; a failure there returns as a correction. Run no full suite and not `test:e2e`. Never commit a rebuilt board bundle (`scripts/check-no-bundle-diff.sh`). This slice touches no `.sh` file; if that changes, `scripts/check-shell-lines.sh` requires an equal removal in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/release-hold-person.ts`, `release-approvable.ts`, `release-group.ts`, the new `releaseApproveButton` rule and its entity field for the bound; `packages/board/src/app/components/ReleaseApprove.tsx`, `ReleaseHold.tsx` (deleted), `ReleaseGroup.tsx` (the two button lines only); `packages/board/src/app/lib/release-approve.ts`; `packages/board/src/server/passkey.ts` and `release-hold-route.ts`; their tests; one changeset.

Out of scope: the cell layout and CSS (wave 2, `bug/the-release-cell-keeps-its-text-readable`), `plot-ask.mjs`, the automatic hold, `releaseHoldable`'s rule. If you find something the plan did not anticipate, report it rather than improvising outside scope.
