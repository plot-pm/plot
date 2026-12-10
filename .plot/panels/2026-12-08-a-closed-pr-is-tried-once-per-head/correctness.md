Position: amend

Lens: correctness. Read on `a5f0a25bf` (docs/panel-w51). Read-only; no tests run.

## 1. Stated cause against main

The cause matches the code. `mergeTick` records a refusal only for `host-refused` (`packages/fleet/src/shared/auto-merge.ts:357`) and for the two `human-comment-*` reasons (`:358-361`); nothing records `pr-not-open`.

`merge` answers `pr-not-open` where `pr === null || pr.state !== 'OPEN'` (`packages/domain/src/workflows/merge.ts:352-353`). The candidate filter (`auto-merge.ts:342-347`) reads only the index row's step, so a stale OPEN row selects the same PR on every pass, and `logMergeAttempt` (`:108-129`) appends one `failed: pr-not-open` line per pass.

The line numbers in the plan are off by about 40 (`:316` is `:357`, `:302-307` is `:342-347`); the cited functions are correct.

## 2. Slices and failing-first tests

The fleet test fails before the fix as written: with no record for `pr-not-open`, three `mergeTick` passes over one row call `mergeAt` three times. The existing conversation-hold tests (`packages/fleet/test/unit/auto-merge.test.ts:491-534`) already drive `mergeTick` over several passes with a shared map, so the harness exists.

The domain test file `merge-not-open.test.ts` is new, so "fails before the fix" there means "does not compile", which is acceptable for a new rule.

Case analysis of the skip rule as designed (hold while head equals the recorded head and the row's `updatedAt` is not newer than the recorded `at`):

- PR merged: correct. One attempt, one line; the row leaves OPEN once the PR pass or the hourly open sweep writes MERGED (`packages/fleet/src/shared/recorded-pr-refresh.ts:166-172`), and an OPEN-only filter never selects it again.
- PR closed, row stale: correct. Same as merged; the sweep writes CLOSED within `OPEN_SWEEP_MS` (1 h, `packages/domain/src/rules/open-sweep.ts:5`).
- New head on the row: correct. The head differs from the hold, so one new attempt, then a new hold for the new head.
- Two refusals on different heads: correct. A map keyed by PR keeps the latest `{head, at}`; a return to an earlier head differs from the stored head and costs one attempt.
- Refusal other than `pr-not-open`: correct and unchanged. `host-refused` stays in `refused`; `head-moved` and the rest record nothing and retry next pass.
- fleetd restart: correct. The map is in memory, so a restart costs one attempt per closed PR, and it also clears any wrong hold.
- PR reopened with the same head: correct only where the PR pass folds the reopen. Reopen moves the host's `updatedAt`, which releases the hold when the delta returns it. The defect in #4007 is that the delta missed the close; the same miss can happen to the reopen. The open sweep does not repair it, because it writes only a MERGED or CLOSED answer for a row the open listing dropped (`recorded-pr-refresh.ts:160-172`), and a reopened PR is in the listing. The row then keeps its old `updatedAt` until the next whole read, up to `PR_FULL_READ_MS` (24 h, `packages/fleet/src/shared/pr-refresh.ts:373`). The merge of a reopened, green, reviewed PR is then delayed up to 24 h, with no line saying why.
- Stale or missing `updatedAt`: the design keeps the hold where either time does not parse. Where the row carried no `updatedAt` at the refusal, `at` is empty and the hold never releases on time; only a new head or a restart releases it. `watermarkOf` (`packages/domain/src/rules/pr-index.ts:16-18`) states that an adapter can leave `updatedAt` unanswered, so this is a reachable state. This is the opposite of `personCommentHolds` (`packages/domain/src/rules/person-comment.ts:26-35`), which the plan cites as the model and which covers nothing on an unparseable time.

## 3. What the change can destroy, hide or stall

It destroys nothing: the hold only skips a merge attempt.

It can stall an OPEN PR without a bound. `pr-not-open` covers three host answers, not two: MERGED, CLOSED and "unknown to the host" (`merge.ts:353`, `pr === null`). `prStateOn` returns null on a `NONE` payload (`packages/domain/src/adapters/host/host-shell.ts:436-437`), and `plot-host.sh` prints `NONE` for a lookup miss and also for a transport failure with empty stderr, which its own comment names as the unfixed case (`skills/plot/scripts/plot-host.sh:2358-2360`, `host_miss_or_fail` at `:2361`). One such answer on an OPEN, idle, green PR sets a hold that no `updatedAt` move releases, because nothing happens on an idle PR. The PR then waits for the daemon's life.

It hides that stall. `mergeTick` returns `steps` from before the skip (`auto-merge.ts:340`), so the step still reads `merge`; the skip writes no run-log line after the first; and no consumer of `steps` displays it. A person sees one `failed: pr-not-open` line and then a PR that never merges.

Recovery is a fleetd restart, which nothing names. The refusal `pr-not-open` is named, but the hold that follows it is not.

## 4. What a person or the fleet sees

The first attempt writes `failed: pr-not-open` with the detail "PR #N is unknown to the host" or "PR #N is CLOSED/MERGED" (`merge.ts:353`). That line is true for the answer the host gave.

The Changelog line is false in one case: it says the pass "stops retrying a PR that the host reports as merged or closed". The rule as designed also stops retrying a PR the host reported as unknown, including a transport failure read as `NONE`.

Later skipped passes write nothing, which matches the `host-refused` precedent and is the point of the plan.

## 5. What the plan must add before the slice lands

- Hold only on a terminal state the host named, or bound the hold in time. Either restrict the hold to a lookup whose `state` is MERGED or CLOSED (this needs `MergeResult` to carry the state, or a distinct refusal for `pr === null`), or let the hold expire after a fixed bound such as `OPEN_SWEEP_MS`. A time bound also covers the missed-reopen case and the missing-`updatedAt` case, and still cuts 1,079 attempts on one head to about one per hour.
- Release the hold where `updatedAt` is missing on either side once the bound passes, or adopt the `personCommentHolds` semantics; state which one, and add a test for "a hold recorded with no `updatedAt` releases after the bound" or the chosen equivalent.
- Name the wiring. `mergeTick` is stateless per call; the map must be created at `packages/fleet/src/server/entry/registryd-main.ts:3723` beside `conversationHolds` and passed through `auto-writes.ts:46` and `runAutoMergePass` (`auto-merge.ts:437-442`). The slice names none of these. The phrase "`MergeRefusals`-shaped map of `{ head, at }`" is wrong: `MergeRefusals` is `Map<number, string>` (`auto-merge.ts:67`); the shape meant is `ConversationHolds` without `reason`. Keep it a separate map, because the PR pass reads `conversationHolds` to write `personComment`.
- Add a fleet test case for a reopened PR whose row is unchanged: with the time bound, `mergeAt` is called again after the bound; without it, the test documents the 24 h delay.
- Add `pr-not-open` to the skip's `why` values only if `SlicePrStep` needs it; `why` is `string` (`packages/domain/src/rules/slice-pr-next.ts:228`), so no type change is needed.
