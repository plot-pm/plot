## Implementation brief — every-booking-decides-on-the-booked-plan (slice: The other bookings are tested from a stale checkout)

- **Plan (canonical):** `docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4385 merged
- **Branch:** `bug/the-other-bookings-are-tested-from-a-stale-checkout` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

This is the last slice of the plan. It waits for `bug/release-resolves-its-tag-on-the-booked-plan` to merge, because both slices change `test/reconcile/booking-callers.test.ts`. Rebase on `origin/main` after that merge before you push.

### What to build

Issue #4329: four callers of `commitAndPush` have no scenario test that shows they decide on the cut's text. `test/reconcile/booking-callers.test.ts` lists them with `ticket: 4329` (on `origin/main` at `7e95153ec`, lines 49 to 52):

| Entry | Noun | `reapply` on the cut |
|---|---|---|
| `packages/board/src/server/entry/record-pr.ts` | PR record | `annotate` at `:195`, `commitAndPush` at `:200` |
| `packages/board/src/server/entry/release-finish.ts` | release | `book(wt)` at `:364`, called again in the `commitAndPush` callback at about `:477` |
| `packages/board/src/server/entry/story-status-move.ts` | story status | `reapply` at `:198`, re-runs `decide` on the cut |
| `packages/board/src/server/entry/supersession.ts` | supersession | `bookSupersession` at `:416` |

Write one stale-checkout scenario test per caller, and change each row from `ticket: 4329` to `scenario: '<test file>'`. The plan's tests annotation is the specification:

1. `test/reconcile/record-pr-decides-on-the-booked-plan.test.ts`: clone B adds a slice line on origin. `plot-record-pr.mjs` from stale clone A annotates the slice on origin's text and keeps clone B's line.
2. `test/reconcile/release-finish-decides-on-the-booked-plan.test.ts`: clone B rejects a sprint plan on origin. `plot-ask.mjs release-finish <version>` from clone A does not book that plan as Released.
3. `test/reconcile/story-status-decides-on-the-booked-story.test.ts`: clone B moves the story's status on origin. `plot-story-status.mjs` from clone A writes onto origin's text, and refuses a move that the domain refuses from origin's status.
4. `test/reconcile/supersession-decides-on-the-booked-plan.test.ts`: clone B approves and delivers the plan on origin. `plot-supersede.mjs` from clone A refuses the Delivered plan. A successor that is present only in clone A still books (`successorElsewhere`, `supersession.ts:262`, `:371`).

Each test must fail if its `reapply` reads the checkout instead of the cut. Show that once per test while you write it: point the reading at the checkout, watch the test fail, then restore the code.

### Settled decisions — do not re-derive them

- **This slice adds tests, not source.** The plan says: no source change unless a test fails. Where a test fails on unchanged source, stop. Commit the failing test as skipped with a comment that names the defect, keep the row on `ticket: 4329`, open an issue with `ai-generated`, and say so in the PR body. Do not fix a caller in this slice.
- **Use the harness of the earlier slices.** `test/reconcile/approve-decides-on-the-booked-plan.test.ts` (#4404), `test/reconcile/needs-design-decides-on-the-booked-plan.test.ts` and the release test from the slice above set up two clones of one bare origin, a fake `gh` on `PATH` and a declared `People` handle. Reuse that set-up. Do not write a second harness.
- **The bundles refuse an unattended caller.** `plot-story-status.mjs`, `plot-supersede.mjs` and `plot-ask.mjs release-finish` refuse `PLOT_UNATTENDED=1` before they read anything. The tests must not set it; clear it in the child environment if the test runner inherits it.
- **Run the bundles, not the shell launchers.** Call `node skills/plot/scripts/board/<bundle>.mjs` in the test, as the earlier scenario tests do. The bundles are built in CI; build them locally with `pnpm build:board` to run the tests, and commit no bundle.
- **The rule is CLAUDE.md, "A Booking Decides On The Text It Writes Onto".** The list in `booking-callers.test.ts` states the verdict, and the test proves only that the list is complete. A row names a scenario only when that scenario passes.

### Done when

- The four test files exist and pass in `node --test test/reconcile/*.test.ts`.
- `booking-callers.test.ts` names a `scenario` for each of the four rows, and no row in it still says `ticket: 4329`. Where a test found a defect, that row keeps the ticket and the PR names the new issue.
- Each test fails when its caller reads the checkout instead of the cut. Record in the PR body how you checked that for each one.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. A PR diff carries no generated bundle (`scripts/check-no-bundle-diff.sh`). This slice touches no `.sh` file. A changeset for `plot` (patch) is optional for a tests-only change; add one only if a source file changes.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists. After this PR merges, the plan is ready for `/plot-deliver every-booking-decides-on-the-booked-plan`.

### Scope guard

This branch owns the four new test files under `test/reconcile/` and the four rows (49 to 52) in `test/reconcile/booking-callers.test.ts`. It changes no file under `packages/*/src/`. The slice above changes the `release` row of `deliver.ts` (line 47) in the same file; keep that row as `origin/main` has it after the rebase.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
