## Implementation brief — the-board-shows-a-review-while-it-runs (slice: Live review word)

- **Plan (canonical):** `docs/plans/2026-12-08-the-board-shows-a-review-while-it-runs.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Branch:** `bug/the-board-shows-a-review-while-it-runs` (base: `main`)
- **Ends as:** one PR to `main` (issue #4023)
- **Review of the code:** per repo convention (`Review: pr`, auto-review on)

The second slice, `bug/review-locks-read-as-reviewer-runs`, is independent and does not wait on this one. It adds the lock reader that feeds runs fleetd did not start. This slice must work for fleetd-started runs alone.

### What to build

The Delivery tab prints `review not asked` on an open PR while `plot-review` runs on its head. Measured 2026-12-08 over the 200 newest reviews in this clone: median 116 s from diff file to verdict file, 25th percentile 87 s, maximum 281 s. The PR index re-asks a row's review only on the PR pass's beat (`PR_READ_BEAT_MS = 60_000`), so the `pending` window is missed or seen once. An operator saw rows go from `review not asked` straight to `review passed`.

Add `liveReviewOf(index, runs, headSha)` in `packages/domain/src/rules/` and make the item mapper call it. It answers `pending` where a live reviewer run names the PR's current head and the index reads `none` or `pending`. Otherwise it answers the index's word.

Where the pieces are on `main` today:

- `reviewOf` (`packages/board/src/app/lib/agent-rows/delivery-readings.ts:241`) maps `pr.plotReview` to the item's review word. `rowItem` (`:321`) sets `item.pr = { ci, review }` for the open PR of an item. This is the call site.
- `REVIEW_WORD` (`packages/domain/src/rules/delivery-work-columns.ts:44`) already prints `review running` for `pending`. Leave it unchanged.
- `roleRuns` (`packages/domain/src/rules/agent-roles.ts:95`) already yields a reviewer `RoleRun` per live `review-in-flight.json` entry. `mapReadings` (`delivery-readings.ts:477`) already receives them as `input.roleRuns`.
- `RoleRun` and `RoleRunSchema` (`packages/board/src/contract/schema.ts:4610`) carry no head. **Add an optional `head` to the reviewer run**, filled from `entry.head` in `roleRuns`, and document it in the TSDoc. Optional and absent for other roles, so an older server still parses. A run with no `head` matches no PR.
- `mapReadings` builds `itemOfPr` from rows. `rowItem` runs before the runs are visible to it, so pass the reviewer runs (PR number, head) into `rowItem`, or apply `liveReviewOf` in a pass after the items exist. Pick one and keep the head comparison inside the domain rule. Compare heads by prefix, because the row's `pr.headSha` can be 40 characters and `entry.head` can be shorter.

### Settled decisions — do not re-derive

- **A finished verdict wins over a lock.** `passed` and `high` in the index are returned as they are, even with a live run on the head. The lock is removed after the status write, so a stale read of a removed lock must not turn a verdict back into `review running`. A test for `passed` with a live run is the guard.
- **A run on another head does not count.** A push during a review makes the run's head differ from the row's. The answer then stays the index's word.
- **The rule is a view word and nothing else.** Do not touch `slicePrNext`, the review arm, the merge arm or `reviewPr`'s re-ask. "A Decision Reads The Index" governs decisions and these keep reading the index and the host. Do not write the index or any state file.
- **Not the lock reader.** Reading `<common git dir>/plot/state/reviews/*.lock` belongs to the second slice. Do not add it here. A lock-based reading with no tests in this slice would also be unreachable.
- **Absent is not false.** An `unread` index word stays `unread`. `liveReviewOf` upgrades only `none` and `pending`, never `unread`.
- **Arrow functions** for every function you write in the domain, the mapper and the tests (CLAUDE.md, "The Domain Package"). Do not convert neighbours. TSDoc states what the export does, its parameters, return and failure, and carries no history.
- **Open question `[question-observed-row]`:** reproduce one fleetd-started review against a running board and state in the PR whether the reviewer row appeared. The plan cannot tell from the code why the operator saw no row. Answer in the PR body, with the observation.

### Done when

The plan's slice `tests:` list is the specification:

- `packages/domain/test/live-review.test.ts`: index `none` with a live run on the current head answers `pending`; index `none` with a live run on another head answers `none`; index `passed` with a live run on the head answers `passed`; index `high` answers `high`.
- `packages/board/test/unit/delivery-readings.test.ts`: an open PR row with `plotReview` absent and a reviewer role run naming the same PR and head maps to `pr.review` `pending`, and `workItemCells` prints `review running`. It fails before the fix with `review not asked`.

Add these because a naive implementation passes without them:

- Index `pending` with no run answers `pending`. This catches a rule that returns `none` when no run exists.
- Index `unread` with a live run on the head answers `unread`. This catches an upgrade that treats absence as `none`.
- A run with no `head` matches no PR. This catches a prefix match against an empty string.
- A run whose head is a 7-character prefix of the row's 40-character `headSha` matches. This catches an equality check.
- A reviewer run on PR A does not change PR B's word.

Plus the repo gates. Add a changeset: first line the description, then the `bumps:` block last, as in `.changeset/a-review-of-an-empty-change-writes-failure.md`, with `plan: docs/plans/2026-12-08-the-board-shows-a-review-while-it-runs.md` and a `plot` patch bump. Do not edit versions by hand. Do not commit a rebuilt `board-server.mjs` or any bundle: `scripts/check-no-bundle-diff.sh` refuses it. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Keep it that way. Check the `RoleRunSchema` change against the `docs/` and contract tests that name it (`pnpm run test:contracts` is selected by the local-checks command, not run by hand).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/` (new `live-review.ts`; the `head` field in `agent-roles.ts`)
- `packages/domain/test/live-review.test.ts` and `packages/domain/test/agent-roles.test.ts` for the `head` fill
- `packages/board/src/app/lib/agent-rows/delivery-readings.ts`
- `RoleRunSchema` in `packages/board/src/contract/schema.ts`
- `packages/board/test/unit/delivery-readings.test.ts`
- one changeset file

Other branches in flight: `bug/review-locks-read-as-reviewer-runs` (same plan, slice 2) edits `roleRuns` and the board server's `readRoleRuns` and adds the lock reader. It touches `agent-roles.ts` too, so keep your edit to `roleRuns` to the one `head` field. The sibling plans `a-held-pr-blocks-delivery-in-every-phase` and `the-sprint-filter-groups-by-tier` (approved the same day) also edit Delivery tab code. Check `git fetch` and the open PRs for `delivery-readings.ts` and `delivery-work-columns.ts` before you start, and report a collision rather than resolving it outside scope.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
