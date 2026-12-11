# A refused desk reset is retried and named

> An agent whose desk reset is refused at take-up leaves its slice held as `refused` until a person dispatches it, the refusal line does not say why git refused, and auto-dispatch reports the plan as `in-flight`; the refusal records its git cause, fleetd retries a desk-reset hold once after a bound, and a hold that retry did not clear shows on the Delivery tab under You › Unblock with the dispatch action.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #4127
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-10, jwloka, plan-PR #4130 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/a-refused-desk-reset-is-retried-and-named`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- `Trees.resetOnto` answers `failed` with the stderr of the git step that refused (`checkout --detach <base>`, or both branch checkouts), and the `refused-slice` record and the tick's `held on refused` line carry it.
- fleetd releases a `refused` hold whose reason is a desk reset once, after a bound, so the next tick offers the slice to a free agent again. A second refusal of the same branch stays held.
- A `refused` hold that the retry has spent shows under You › Unblock on the Delivery tab with the dispatch action. The action is always shown and is disabled with its reason where the slice is not startable.
- Auto-dispatch reports a slice that is refused and free as `refused`, not `in-flight`.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The Delivery tab gains one You › Unblock reason; the board reads it from the domain placement rule. -->

## Motivation

Issue #4127 measured three refusals in fleetd's log, each followed by silence until a person noticed: 2026-11-24 21:16 (agent `4c9c6301`), 2026-12-08 08:26 (agent `b6f20791`, `bug/an-absent-spawn-contract-blames-no-spawner`, held two days and four auto-dispatch passes until a manual `plot-dispatch-command.mjs --branch`), and 2026-12-10 18:37 (agent `ed71d1a8`, `bug/unread-branch-token-strips-trailing-markup`, #2859).

Verified on `origin/main` at `e24a682b6` on 2026-12-10. The issue's line numbers hold, and the reading adds three findings:

- **The loop gives the slice back.** `agentLoop` row 4 (`packages/domain/src/workflows/agent-loop.ts:670-690`) writes `refused-slice` for a refused `desk-reset` with the reason `the desk reset at take-up was refused, claim: <claim or unknown>`, then `assignment-clear`. A refused `commit` or `push` writes no `refused-slice`.
- **The cause is dropped at the port.** `resetOnto` (`packages/domain/src/adapters/trees/trees-git.ts:692-725`) returns `failed<void>()` with no reason at the `checkout --detach` step and at the end where both branch checkouts failed, though `failed(reason?)` (`packages/domain/src/port-result.ts:33`) accepts one. `takeUpLine` (`packages/fleet/src/server/entry/worker-loop.ts:1417`) and the `refused-slice` write therefore name no git error. The comment at `trees-git.ts:719` says the usual cause is another worktree holding the branch, which no line records. The reset gate `the-reset-gate-refuses-a-head-move-without-hard` is not in this path: `resetOnto` runs `checkout`, never `reset --hard`.
- **Nothing ends the hold but a person.** `RefusedSliceRecord` (`packages/domain/src/ports/refused-slices.ts`) is a set that a person's dispatch releases and "nothing ages out". `rules/queue.ts:657` holds a claimable slice as `refused` for as long as the line exists. The Delivery placement has no reason for it: `YOU_GROUP_OF` (`rules/delivery-placement.ts:229`) holds no `refused`.
- **The in-flight report is a second effect of the same hold.** `skippedPlans` (`rules/auto-dispatch.ts:894-945`) counts a branch as `flying` while `inFlight` holds it, and `pruneInFlight` keeps a mark while the pulse shows the branch startable and no live registry entry holds it. A refused slice stays startable in the pulse and never gets a registry entry, so its mark outlives the 90 s TTL wherever a delivery pass renews it. This is the reading to confirm in the slice, see `[question-in-flight-cause]`.

## Design

### Approach

- **`[decision-cause-at-the-port]` `resetOnto` answers `failed` with the git stderr of the step that refused.** The first line of stderr, bounded to 200 characters, goes into `failed(reason)`. `PortResult` carries the reason already; no port shape changes. `performLoopWrites` returns the failed result with `applied`, and `takeUpRefusalOf` reads it. The TSDoc of `resetOnto` names the two failing steps.
- **`[decision-cause-on-the-record]` The loop's decision carries the cause.** `AgentLoopReadings` gains `takeUpCause: string` (empty where none is known), read from the failed result by the worker-loop entry. The `refused-slice` write's reason becomes `the desk reset at take-up was refused: <cause>, claim: <claim>`, and `takeUpLine` prints the same cause. The refusal line the queue prints reads the record, so it names the cause with no further change.
- **`[decision-retry-once]` fleetd retries a desk-reset refusal once after a bound.** A new domain rule `refusedRetryDue` in `packages/domain/src/rules/refused-retry.ts` takes the refusal's `at`, its `reason`, the retry count and `now`, and answers `due`, `waiting` or `spent`. A refusal whose reason starts `the desk reset at take-up was refused` is due after `REFUSED_RETRY_MS` (10 minutes) and only while no retry was recorded for the branch. A refusal of any other origin is never retried by this rule. fleetd's tick calls `RefusedSliceRecord.release(branch)` for a due branch and writes a retry mark; the next refusal of the same branch finds the mark and reads `spent`. The mark lives in `.plot/state/refused-retries.tsv` beside the record, under the common git dir, and a person's dispatch clears it with the hold.
- **`[decision-unblock-placement]` A spent refusal is a person's item.** `delivery-placement.ts` gains the You reason `slice-refused` in group `unblock`, with the verb Dispatch and the action `dispatch`. The row names the slice, the cause and the command from `dispatchCommandHint`. The control always shows. `refusedDispatchAction` in the same rule file answers enabled where the branch is startable, and otherwise disabled with the missing criterion in words (`no brief`, `slice not claimable`, `agent live`). No `.tsx` decides either.
- **`[decision-not-in-flight]` Auto-dispatch names a refused slice `refused`.** `PlanSkipReason` gains `refused`, and `skippedPlans` takes the set of refused branches and counts such a branch under `refused` before `flying`. The reason sentence names the dispatch command. The planner's own startable set is unchanged, because a refused slice is already not handed to an agent by the queue.
- **`[decision-no-reset-gate-change]` The reset gate stays as it is.** The path runs `checkout`, so no gate refuses it. A `resetOnto` refusal for a dirty desk is a git refusal and now shows as its stderr.

### Open Questions

- [ ] `[question-retry-bound]` Is 10 minutes the right bound, and is one retry enough? The 2026-12-08 hold was caused by a state a retry may not change. Recommendation: one retry at 10 minutes, then a person; measure the spent count in the run log before a second constant.
- [ ] `[question-in-flight-cause]` Does the `in-flight` report come from `pruneInFlight` keeping a mark for a startable refused branch, or from the delivery pass renewing it? Recommendation: the slice's first test reproduces the report from a pulse that holds the refused branch, and the fix follows what the test shows.
- [ ] `[question-retry-vs-person]` Should a retry skip a branch whose cause names another worktree holding it? That cause needs a person or a reap, and a blind retry re-fails. Recommendation: retry only where the cause does not name a held branch, and place the held-branch case under You at once.

## Slices

### The refusal names its cause and ends

- `bug/a-refused-desk-reset-is-retried-and-named` — `resetOnto` answers with the git cause, the `refused-slice` reason and the take-up line carry it, fleetd retries a desk-reset hold once, a spent hold shows under You › Unblock with the dispatch action, and auto-dispatch names a refused slice `refused` <!-- builds: the failed(reason) in resetOnto in trees-git.ts and trees-fixture.ts, takeUpCause in AgentLoopReadings and the reason in agent-loop.ts, takeUpLine in worker-loop.ts, refusedRetryDue and REFUSED_RETRY_MS in rules/refused-retry.ts, the retry mark beside RefusedSliceRecord, the fleetd tick call, the slice-refused You reason and refusedDispatchAction in delivery-placement.ts, the refused PlanSkipReason in auto-dispatch.ts --> <!-- tests: tests that fail before the change. packages/domain/test/trees-git.test.ts: resetOnto over a repository where the base does not exist answers failed with the checkout stderr, and where another worktree holds the branch answers failed naming it (fails before: the reason is empty). packages/domain/test/workflows-agent-loop.test.ts: a refused desk-reset with takeUpCause set writes a refused-slice whose reason holds the cause (fails before: the field is missing). packages/domain/test/refused-retry.test.ts: due at the bound, waiting below it, spent after one retry, never due for a non-reset reason. packages/domain/test/delivery-placement.test.ts: a spent refused slice places under You › Unblock with reason slice-refused, and refusedDispatchAction is disabled with no brief where none exists. packages/domain/test/auto-dispatch.test.ts: skippedPlans names a plan whose only eligible branch is refused and in flight as refused. packages/fleet/test/unit/registryd-main.test.ts: a counting record shows the tick releases a due branch once and not a second time --> → TBD → #4135

## Notes

Created on 2026-12-10 from issue #4127. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The cause, the retry and the placement read the same record, and a retry without the cause would repeat a refusal nobody can read.

The issue offers a retry or a You placement. The plan takes both in order: a retry for the transient case and the placement for the case a retry did not clear, so the refusal never ends in silence.

**Docs to update:** the TSDoc of `resetOnto`, `RefusedSliceRecord` (its "nothing ages it out" paragraph) and `skippedPlans`.

**Proposed MoSCoW tier:** Should.
