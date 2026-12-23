# fleetd reuses a not-merged reading

> fleetd's tick clears its merge memo every 60 s, so the queue and the supervisor ask `pr-merged` again for every claimable slice and every registered agent on every tick; the memo holds a `not-merged` or unanswered reading for a bounded time and a `merged` reading at any age, as the idle pass already does, while the hand-over check still asks the host fresh.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #4098
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-10, jwloka, plan-PR #4101 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/fleetd-reuses-a-not-merged-reading`
- **Delivered:** 2026-12-10
- **Released:** 2026-12-11, v2.46.0

## Changelog

- fleetd's merge memo keeps a branch's `not-merged` or unanswered `pr-merged` reading across ticks for 10 minutes and a `merged` reading at any age. An unchanged estate costs at most one `pr-merged` call per branch per 10 minutes instead of one per branch per tick.
- The hand-over check keeps asking the host fresh. A reused `not-merged` reading never starts, releases or deletes anything.
- The idle pass and the queue and supervisor worlds share one rule and one constant for the reuse bound.
- The comment above `queuedHasLanded` in `queue-reading.ts` states what the code asks.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's fleet view reads the same queue reading; a slice whose PR merged shows `already-merged` up to 10 minutes later than before, and the hand-over check still refuses it. -->

## Motivation

In a one-day Bitbucket run on 2026-12-09 in an adopting repository (19 live plans, 50 branches), fleetd made 407 `pr-merged` calls against a total of about 310 Bitbucket requests per hour. On Bitbucket each `pr-merged` call is one request (`skills/plot/scripts/plot-host.sh:4066`). The PR index works on Bitbucket (`bitbucket.json`, `settledMergedHeadsFrom`), so the cost comes from the population the index cannot settle by design: a claimable slice has no ref and no PR, and the index never says `pr: 'none'` (CLAUDE.md, "A Decision Reads The Index").

Verified on `origin/main` at `da754c37d` on 2026-12-10. The line numbers in #4098 hold:

- **The queue asks per claimable, briefed slice.** `packages/fleet/src/shared/queue-reading.ts:447-455` asks `world.queuedHasLanded` for every queue entry that is claimable, has its brief and is absent from the merged set and from the number lookup's `answered` map. The loop covers every plan whose phase is not in `FINISHED_PHASES` (`:428`).
- **The queue asks once more per registered agent.** `queue-reading.ts:488` calls `world.sliceHasMerged` for every entry with a branch.
- **The memo lives for one tick.** `queuedHasLandedOf` (`packages/fleet/src/server/entry/registryd-main.ts:1306` passes `askMerged` to it, defined at `:1026`) goes through `mergeMemoOver` (`:703`). `beginTick` calls `merges.clear()` at `:778`, and `TICK_INTERVAL_MS` is 60 000 (`packages/fleet/src/server/entry/registryd.ts:91`). The memo holds a promise map and a settled-heads promise, and `clear` drops both.
- **The idle pass already reuses.** `idleMergeReusable` (`packages/domain/src/rules/slice-idle.ts:227`) reuses a `merged` reading at any age and a `not-merged` or `unanswerable` one for `IDLE_MERGE_REASK_MS`, 10 minutes. `idleWorldForRepo` (`registryd-main.ts:1490-1510`) holds the readings in its own map, over the tick's memo, so the memo and the idle pass answer one question under two policies.
- **The hand-over world is deliberately outside the memo.** `handOverWorldForRepo` (`registryd-main.ts:1388`) asks `host.prMerged` directly, and its TSDoc (`:1360-1368`) states why: a hand-over wants a second, fresher reading.
- **The comment at `queue-reading.ts:330` is stale.** It says the question goes only to a slice that `isHandOverReady` would otherwise pass. The code at `:447-455` asks every claimable, briefed slice that has no answer yet, and `isHandOverReady` runs later in `whyNotReady` (`packages/domain/src/rules/queue.ts:620`).

## Design

### Approach

- **`[decision-one-rule]` One domain rule decides whether a held merge reading is reused.** `idleMergeReusable` generalises to `mergeReadingReusable` with `MERGE_REASK_MS` (10 minutes) and `MergeHeld` in `packages/domain/src/rules/slice-idle.ts`, or in a new `rules/merge-reading.ts` where the idle pass is no longer the only reader. A `merged` reading is reused at any age, because a merged PR cannot revert on the host. A `not-merged` or `unanswerable` reading is reused while it is younger than the bound. The rule keeps today's behaviour for a reading dated in the future: not reused. The idle pass and the memo import the one rule and the one constant, and the old names are removed.
- **`[decision-memo-holds]` `mergeMemoOver` holds readings across `clear`.** `clear` still drops the per-tick promise map and the settled-heads promise, so a tick still reads the PR index first. A new map of `MergeHeld` entries, keyed by branch, survives `clear`. `ask` answers from it where `mergeReadingReusable` allows, and otherwise asks the host and stores the reading with the clock's time. The memo takes a `now` function, default `Date.now`, so a test runs the clock. The held `PortResult` is rebuilt from the stored word, so a consumer that derives its own word from a failed call still reads `unanswerable` as silence and never as `not-merged`. A branch the index settles as merged is answered `merged` with no call and no hold.
- **`[decision-hand-over-fresh]` The hand-over world stays fresh.** `handOverWorldForRepo` keeps asking `host.prMerged` directly. A reused `not-merged` reading at the queue can offer a branch whose PR merged in the last 10 minutes to the matcher; the hand-over check asks the host again before any agent starts, and refuses it. The reuse therefore delays a reading and decides nothing destructive. A test holds this pair.
- **`[decision-idle-map-goes]` The idle pass drops its own map.** The memo now owns the held readings, and two stacked 10-minute holds would reuse a reading for up to 20 minutes. `idleWorldForRepo` asks the memo and keeps its pruning of branches that lost their desk only where it still holds state. The 10-minute bound for the idle pass stays the same number through the shared constant.
- **`[decision-comment]` The comment above `queuedHasLanded` states the code.** It says the host question goes to every claimable, briefed slice that no listing or number lookup answered, across all plans not in a finished phase, and that the memo bounds the cost.
- **`[decision-no-plan-hold-skip]` The slice does not skip `queuedHasLanded` for a held slice.** #4098 asks to skip the question for a slice that a plan-level hold already blocks. The only plan-level hold in the queue read is a finished phase, and `queue-reading.ts:428` already skips those plans before any branch is read. Every other hold is per slice and is derived after the landing answer: `waitHeld` is computed in `packages/domain/src/rules/queue.ts:1007`, and `whyNotReady` tests `landed` first (`:602-603`) and `assigned`, `waits`, `slice-unnamed` and `refused` after it. `behindUnknownLanding` (`:720`) reads the landing answers of every slice in the plan to mark the slices behind an unanswered one. Skipping the question for a slice held later changes the printed reason (`already-merged` or `merge-unknown` becomes `assigned` or `waits`) and the `priorUnknown` marks, so it needs its own decision. The reuse bound above removes most of the cost without that change.

### Open Questions

- [ ] `[question-skip-held]` Does the queue skip `queuedHasLanded` for a slice already held by `assigned` (a running agent's manifest is read before the loop, `queue-reading.ts:407-413`) or by `refused`? It saves calls and changes the hold reason a person sees, and `behindUnknownLanding` loses an input. Recommendation: no, until a measurement after the reuse bound shows calls still dominate.
- [ ] `[question-supervisor-consumers]` The supervisor world's `merge` reads the same memo. The slice lists every consumer of `merges.ask` and confirms none is destructive (a reap, a release, a phase flip). A destructive consumer reads the host fresh or the index, as "One Answer To Did This Land" requires. Recommendation: confirm in the slice and split such a consumer off the memo.
- [ ] `[question-bound]` Is 10 minutes the right bound for the queue? A queued slice whose PR merges is offered to the matcher for up to 10 minutes and refused each time by the hand-over check, and a registered agent whose slice merged keeps its desk up to 10 minutes longer. Recommendation: keep one bound shared with the idle pass, and measure the refusal count in the run log before a second constant.
- [ ] `[question-bitbucket-budget]` The 2026-12-09 figure is one operator's run. The slice's test counts calls over an unchanged estate fixture, and the plan records no per-hour target. Recommendation: keep the test as the proof and take the post-merge hourly count from the next Bitbucket run.

## Slices

### The memo holds a merge reading

- `bug/fleetd-reuses-a-not-merged-reading` — `mergeMemoOver` keeps `not-merged` and unanswered readings for one bound and `merged` readings at any age, over one shared domain rule and constant; the hand-over world stays fresh; the stale comment is fixed <!-- builds: mergeReadingReusable and MERGE_REASK_MS replacing idleMergeReusable and IDLE_MERGE_REASK_MS in packages/domain/src/rules, the held-readings map and the now parameter of mergeMemoOver in registryd-main.ts, the idleWorldForRepo change, the comment above queuedHasLanded in queue-reading.ts, the consumer audit of merges.ask --> <!-- tests: tests that fail before the change. packages/domain/test: mergeReadingReusable reuses merged at any age, reuses not-merged and unanswerable below the bound, refuses at the bound, refuses a reading dated ahead of now, and refuses undefined (fails before: the export is missing). packages/fleet/test/unit/registryd-main.test.ts: a counting host over five consecutive ticks, clear called between ticks, for an unchanged estate of three branches reads not-merged and asks prMerged once per branch, and asks again once the clock passes the bound (fails before: 15 calls); a branch read merged asks once across the same ticks and a later 24-hour clock; an unanswerable reading is reused below the bound and reads as unanswered, never as not-merged; a branch the index settles as merged asks the host zero times. packages/fleet/test/unit/queue-reading.test.ts: over consecutive ticks sharing one memo the queue's queuedHasLanded and sliceHasMerged ask the host once per branch per window. packages/fleet/test/unit/registryd-idle.test.ts: the idle pass over the memo still reuses a not-merged reading for the bound and not for twice the bound. packages/fleet/test/unit/registryd-wiring.test.ts: handOverWorldForRepo asks the host on every call after the memo holds not-merged for the same branch, and its answer is merged where the host now says merged (the hand-over path still asks) --> → TBD → #4113

## Notes

Created on 2026-12-10 from issue #4098. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The rule, the memo and the idle pass change together, because the idle pass's own map and the memo's held map must not both hold a reading, and the three tests that count calls need the shared clock.

Design direction from the issue is adjusted in one place: the issue asks the queue to skip `queuedHasLanded` for a slice a plan-level hold blocks. The code shows no such hold before the landing answer, so the plan keeps the question and bounds its cost instead (`[decision-no-plan-hold-skip]`, `[question-skip-held]`).

**Docs to update:** the TSDoc of `mergeMemoOver`, `mergeReadingReusable` and `idleWorldForRepo`; the CLAUDE.md paragraph "The tick's merge memo reads the store's settled merged heads before it asks the host", which states the idle pass's own 10-minute reuse and must state that the memo holds the reading.

**Proposed MoSCoW tier:** Should.
