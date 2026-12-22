## Implementation brief — every-booking-decides-on-the-booked-plan (slice: A release resolves its tag on the booked plan)

- **Plan (canonical):** `docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4385 merged
- **Branch:** `bug/release-resolves-its-tag-on-the-booked-plan` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

The slice above, `bug/approve-decides-on-the-booked-plan`, merged as #4404. `bug/the-other-bookings-are-tested-from-a-stale-checkout` waits for this slice to merge.

### What to build

The observed failure (#4328): `plot-deliver.mjs --release <version> <slug>` resolves the tag from the checkout's plan text and books onto the default branch's plan text. A stale clone A holds a Delivered plan whose one slice reads `→ #10`, merged before `v1.0`. On origin, clone B rejects the plan, adds a slice `→ #12` that merged after `v1.0`, and delivers it again. A release of `v1.0` from clone A resolves `v1.0` from `#10` alone, and `bookRelease` books the plan as Released in `v1.0` on origin, although `#12` is not in `v1.0`.

The cause, verified on `origin/main` at `95cd81805`, in `packages/board/src/server/entry/deliver.ts`:

- `runRelease` reads the `→ #` annotations from the checkout (`planStore.readText(absPlanFile)`, `branchClaims`, `releasePr`, about `:903`-`:922`).
- It asks `prState` and `tagsContaining` for each PR and runs `releaseTag` (`:984`) once, before any booking worktree exists.
- `bookRelease` (`:823`) receives only `{ rel, slug, tagDate, tag, caller }`. It runs the domain's `release` on the cut's text, but with the tag that was resolved from the checkout. The `reapply` at `:1044` re-runs `bookRelease` with the same booking, so a retry does not repair it.

Build this:

1. Move the PR-row reading and the `releaseTag` resolution into a step that `bookRelease` runs on the cut's text: read the plan at `path.join(wt, rel)`, take `branchClaims` and the deferred flags from that text, run `releasePr`, ask `prState` and `tagsContaining` per PR (keep `carriedRelease`), and run `releaseTag` with the named version (`args.releaseVersion`, carried on the booking).
2. Where `releaseTag` refuses, `bookRelease` returns `{ refused: <detail> }` with `releaseTag`'s detail, and nothing is written. The `reapply` path already turns that into `Refused`.
3. Widen `bookRelease`'s port type with `host`, `refs` and `scripts`, as `DeliveryPorts` (`:305`) does for the delivery booking. Take the tag date from the tag the cut resolved, not from the early reading.
4. Update the two `bookRelease` calls in `packages/board/test/unit/ladder-real-repo.test.ts` (`:174`, `:177`) to the new signature.
5. In `test/reconcile/booking-callers.test.ts`, change the `deliver.ts` `release` row (`:47`, now `ticket: 4328`) to `scenario: 'test/reconcile/release-resolves-its-tag-on-the-booked-plan.test.ts'`.

The early reading in `runRelease` may stay as an early refusal and for the dry run's `step:` lines. It must not decide the write.

### Settled decisions — do not re-derive them

- **The rule is the one in CLAUDE.md, "A Booking Decides On The Text It Writes Onto".** `commitAndPush` cuts the booking from `origin/<default>` and calls `reapply` on every cut. Every reading that decides the write is taken again from the cut's text. A reading from the checkout is an early refusal and nothing more.
- **Follow the shape slice 1 used.** `bug/approve-decides-on-the-booked-plan` (#4404) did the same move for `approve`. Read its diff and its scenario test, `test/reconcile/approve-decides-on-the-booked-plan.test.ts`, for the two-clone set-up and the fake host. Do not invent a second harness.
- **`releaseTag` is unchanged.** The domain rule (`packages/domain/src/rules/release-tag.ts:137`) already resolves from the latest-merged row by `mergedAt` and refuses `no-tag`, `tag-does-not-contain` and `tag-misses-pr`. This slice changes which text feeds it, not the rule.
- **The `all-foreign` arm keeps its behaviour.** Where every non-deferred PR is in another repository, the cut uses the named version with no host call, as `runRelease` does today. Re-derive the arm from the cut's text, so a cut that gained a local PR is resolved as a local one.
- **A release needs a person.** `runRelease` refuses `PLOT_UNATTENDED=1` before it reads anything. The scenario test must not set it.

### Done when

The plan's `## Slices` annotation for this branch is the specification. The assertions that a naive change would pass without:

- From stale clone A, after clone B's re-delivery on origin, `plot-deliver.mjs --release v1.0 <slug>` refuses with `releaseTag`'s detail (`no-tag` or `tag-does-not-contain`, naming PR #12), and origin's plan still reads Delivered. This fails before the change: origin reads Released, v1.0. A fix that refuses only in the early reading passes the first run but not a push retry; assert on origin's text, not only the exit code.
- The same clone with no change on origin releases in `v1.0`.
- A fake `gh` on `PATH` answers `prState` for #10 and #12.
- `booking-callers.test.ts` passes with the `release` row naming the new scenario test.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. A PR diff carries no generated bundle (`scripts/check-no-bundle-diff.sh`). This slice touches no `.sh` file; if it does, `scripts/check-shell-lines.sh` refuses growth, and the payment is shell removed in the same change. Add a changeset for `plot` (patch), description first, `bumps:` block last.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/entry/deliver.ts` (the release arm and `bookRelease` only), `packages/board/test/unit/ladder-real-repo.test.ts` (the two `bookRelease` calls), the new `test/reconcile/release-resolves-its-tag-on-the-booked-plan.test.ts`, the `release` row in `test/reconcile/booking-callers.test.ts`, and a changeset. The delivery arm (`bookDelivery`) and its scenario test are not in scope.

No other W52 slice is in flight: all seven merged (#4399 to #4405). The next slice of this plan, `bug/the-other-bookings-are-tested-from-a-stale-checkout`, starts after this one merges and adds its own rows to `booking-callers.test.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
