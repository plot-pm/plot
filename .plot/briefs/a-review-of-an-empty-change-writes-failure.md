## Implementation brief — a-review-of-an-empty-change-writes-failure

- **Plan (canonical):** [docs/plans/2026-12-08-a-review-of-an-empty-change-writes-failure.md](../../docs/plans/2026-12-08-a-review-of-an-empty-change-writes-failure.md) on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/a-review-of-an-empty-change-writes-failure` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` status on the head (the ruleset requires it since 2026-10-15)

One slice, no slice above or below it, no `waits:` line.

### What to build

PR #1816 held only its claim commit. On 2026-10-16 `plot-review` ran a reviewer on it, found nothing, wrote `plot/review: success` ("no HIGH findings"), and the PR merged as a squash commit that changes no file. The slice it stood for reads as merged and was never built. Cause, verified on `origin/main` at `ab2bf0ba6`: `reviewRequestBlock` (`packages/domain/src/rules/review-verdict.ts:101`) writes `- (none)` for an empty file list, and `review.ts` (`packages/board/src/server/entry/review.ts:452-469`) starts the reviewer with no check on `change.files`.

The change:

- Add `emptyChange(files: readonly string[]): boolean` to `packages/domain/src/rules/review-verdict.ts`. It is an arrow function with a TSDoc block that states what it returns and nothing about history. It answers true where the list is empty, or where every path satisfies `isBlockedMarker` (`rules/claim-only-slice.ts:13`). Import `isBlockedMarker`; do not copy its test.
- In `review.ts`, right after `readChange` succeeds (`:453`), call `emptyChange(change.files)`. Where it answers true, start no reviewer, post no findings comment, write `plot/review: failure` on `sha` with the description `empty-change: PR #<n> changes no file`, and return `{ code: EXIT.refused, lines: [..., 'plot-review: ... empty-change ...'] }` (exit 3, one line naming `empty-change`).
- Update the module doc of `review.ts` (`:44-75`) to name the `empty-change` failure, and the TSDoc of `reviewRequestBlock` so it no longer explains the "(none)" case.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The run writes `failure`, not nothing.** #1817 asks for no status. `markPending` (`review.ts:369`, called at `:438`) writes `pending` before the change can be read in the review worktree, so returning silently leaves `pending` on the head for the stale-pending path to re-ask. `failure` ends the review of that head, blocks fleetd's merge arm (needs `plot/review` success), and no later run replaces it at the same head (`review.ts:599`: "already carries a failure status"). A new head that changes files gets a new review. Do not return without a status.

**The check sits before `carriedReview`, not after.** `carriedReview(sha, change.diff, priorReviews(...))` at `:458` carries a passed review to a head with an equal change. An empty diff equals the diff of an earlier empty head, so a check placed after it can carry an old `success` onto a PR that changes nothing, which is the PR #1816 outcome again through another path. Put the check ahead of the diff write and the carry. Add a test with a prior `success` review of an empty diff in `priorReviews`, and assert the new head still gets `failure`.

**Write the status through the host directly, not through `finishReview`.** `finishReview` (`:560`) derives `success`/`failure` from `counts.high`, posts findings, and refuses where a trusted `failure` is already on the head or a newer `pending` run superseded this one. Zero HIGH findings would give `success`. Do reuse its two guards: read `readTrusted(deps, pr.number)` and write nothing where the head already holds a `failure` or another run's `pending` (`description !== run <runId>`), so a second run does not overwrite a newer run. The `targetUrl` is `pr.url`, the `context` is `REVIEW_CONTEXT`, as in `finishReview`.

**Marker-only is empty too.** A `PLOT-BLOCKED*` file is a question to a person, not work; `carriedWorkOf` already applies `isBlockedMarker` to a merged branch for the same reason. A documentation-only change is work and is reviewed as before.

**Rules carried over unchanged:** absent is not false. A change that could not be read (`change.ok === false`) keeps its existing refusal, "the change could not be read"; an unread change is not an empty one, and `emptyChange` runs only on a successful read. Read the exit code, not the emptiness.

**Out of scope, and the plan says why.** #1817 also asks that the slice PR step refuse to mark a claim-only PR ready. `openSlicePr` already reports a `marker-only` notice (`rules/slice-pr.ts:360`) and `markReadyDecision` (`rules/mark-ready.ts:43`) reads no file list. That half stays on the issue (`[question-ready-step]`). The other eight members of #1833 (#1706, #1710, #1727, #1799, #1806, #1808, #1811, #1814) stay open. Do not touch them.

### Done when

The plan's slice `tests:` line is the specification:

- `packages/domain/test/review-verdict.test.ts`: `emptyChange([])` and `emptyChange(['PLOT-BLOCKED.md'])` answer true; a list with one source file answers false. Also assert a mixed list (`['PLOT-BLOCKED.md', 'src/a.ts']`) answers false: an implementation that tests only the first path, or `some` instead of `every`, passes the other three.
- `packages/board/test/unit/review.test.ts`: a `readChange` stub answering `files: []` and an empty diff. Assert the agent run is never started, the host receives exactly one `commitStatus` with state `failure` and a description naming `empty-change`, and the outcome code is 3. This fails before the fix (the agent runs and `success` is written). Assert "exactly one" status: `markPending`'s `pending` is a separate call, so count the `failure` writes and assert no `success` write.
- A marker-only stub (`files: ['PLOT-BLOCKED.md']`) gives the same result.
- The carry case above: a prior `success` review of an empty diff does not carry.
- A stub with one source file still runs the reviewer, so the check does not refuse everything.

Plus the repo's gates: no committed bundle diff (`scripts/check-no-bundle-diff.sh`), and a changeset in `.changeset/` for `plot` with the description first and the `bumps:` block last (the plan's Changelog line is the description). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally. This change is TypeScript only: no `.sh` file should change, so `scripts/check-shell-lines.sh` has nothing to count. If one does change, pay for the growth in the same change.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through the controller, never `gh pr create`:

```bash
skills/plot/scripts/plot-open-pr.sh          # the current branch
skills/plot/scripts/plot-open-pr.sh --draft  # while the work is still moving
```

The opener records `→ #<number>` on this branch's line in the plan; do not edit the plan by hand.

### Scope guard

This branch owns `packages/domain/src/rules/review-verdict.ts`, `packages/board/src/server/entry/review.ts`, their two test files, and the changeset. It does not own `packages/domain/src/rules/slice-pr.ts`, `mark-ready.ts` or `claim-only-slice.ts` (read `isBlockedMarker`; do not change it). `docs/automation-spectrum.md` row 8 is unchanged. Recent briefs touch the same `review.ts` area (the carry of a passed review landed in `abcfda97e`; `a-review-opens-no-issue` and `a-review-run-past-its-bound-is-dead` are briefed on the review run): rebase on `origin/main` before the PR and read any conflict in `review.ts` rather than taking either side.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
