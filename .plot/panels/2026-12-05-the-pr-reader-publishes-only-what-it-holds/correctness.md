# Correctness juror — the-pr-reader-publishes-only-what-it-holds

Position: amend

What I read: the plan; issues #2724 and #2739 (bodies, via `gh issue view --json body`); `packages/fleet/src/shared/fleet-clock.ts:230-375`; `packages/fleet/src/shared/pr-refresh.ts:1342-1420` and `:1740-1830`; `packages/domain/src/rules/known-pr.ts:160-230`; `packages/fleet/src/server/entry/registryd-main.ts:1150-1205`; `skills/plot/scripts/plot-host.sh:4340-4360`; `packages/fleet/test/unit/fleet-pr-index.test.ts:136-175`; `packages/domain/test/known-pr.test.ts:92-95`. What I ran: greps and `sed` only. I ran no test.

## 1. Does the plan solve the stated problems? Are its claims about the code true?

The cited code supports the Motivation:

- `fleet-clock.ts:312` publishes the heartbeat before `if (verdict.value === 'held') return;`. #2724's first MEDIUM is fixed, as the plan says.
- `:314-317` adopts the published state while `state.prAt === null`. `:324-332` calls `writeReaderState` inside the gate-open branch and makes no holder check after `refreshPrs`. True.
- `pr-refresh.ts:1781` computes `fenced` locally and never returns it. `refreshPrs` returns `Promise<void>` (`:1342`), so the plan must change the signature. That is a small change, and the plan already implies it.
- `known-pr.ts:222-229` asks no age question, and `MERGED_DELTA_OVERLAP_MS` is 60 000 (`:173`). True. The rule's own doc at `:197-215` argues explicitly that it takes no `now` and "costs nothing by staying narrow forever". Slice 2 reverses that argument, so the slice must rewrite the doc and not only the signature.

Three gaps in what the plan understands:

- **The fence result is the wrong signal for the publish.** `fenced` is read at `pr-refresh.ts:1781`. After that, the pass still awaits `refreshForeignPrStore` (host calls), `world.afterAnswer(map)` (`refreshRuns`, which makes CI connector calls), and the scheduling, all before `fleetPrs` reaches `writeReaderState`. A takeover during those awaits passes the fence and still publishes stale state. That is the defect the slice exists to remove. The plan's two-part condition ("the fence did not refuse, or no write was attempted and a holder check …") is therefore weaker than one rule, and also more complex: run `fenceFold(prLock, key)` immediately before `writeReaderState` on every gate-open beat, and publish only where it answers true. The check costs one local file read per gate-open beat. This also covers every exit that writes nothing: the `catch`, the `allUnknown` path, and the issue-gate backoff return at `pr-refresh.ts:~1400`. With this rule, `refreshPrs` needs no new return value.
- **The heartbeat half of #2724's second MEDIUM is not addressed, and the plan does not say so.** The issue says the old holder "stamps the shared `fleetd` heartbeat for a process that no longer holds the lock". Since `:312` the heartbeat is a liveness signal published on `held` beats too, by design (CLAUDE.md, *The reader lock and its reader-state file*). It is therefore no longer a holder claim, and that half is obsolete. The plan should state this in Motivation, so that an implementer does not fence the heartbeat as well and break the rule that a `fleetd` heartbeat makes a standalone reader exit.
- **Slice 2 fixes the tick's merged set, not the index.** The store's own refresh delta uses the same `pr-list --since` → `--search "updated:>$since"` (`plot-host.sh:4359`). A merge that search missed therefore leaves the store's row OPEN until the daily full read in `prWindowFor`. The hourly plain listing corrects only `mergedBranches` in `registryd-main.ts`. That limit is correct and must stay: folding the tick's listing into the store would make a second writer of `foldPrIndex`, which the *One writer* rule forbids. The Summary, however, says a missed merge "is seen within the hour", and the Changelog line says "fleetd's merged set", which is accurate. Other readers of the stale OPEN row are bounded by their own host re-asks: the merge arm and the review arm re-ask before they act, and the merge memo and the plan walk treat a non-settled row as *ask the host*. The board, however, still shows the PR as open for up to 24 h. The plan should state this explicitly and say that the slice writes no index.

The index invariants hold under both slices. Neither slice makes the index say *no*. The merged set's absence-means-not-merged reading is the licensed consumer in CLAUDE.md (*One consumer reads a complete store plus a host delta*), and an hourly `full` only widens what that consumer sees. That CLAUDE.md paragraph describes the delta/full ladder, so slice 2 must update it with the age bound. The plan's Board-impact comment covers no doc changes.

## 2. Is the split right?

Yes. The two slices touch disjoint files (`fleet-clock.ts` and `pr-refresh.ts`, against `known-pr.ts` and `registryd-main.ts`), and each slice can land alone. Test notes:

- Slice 1 names "fleet-clock tests". The `fleetPrs` fence test lives in `packages/fleet/test/unit/fleet-pr-index.test.ts:136` ("fences the fold…"), which asserts only the store file. Extend that test to assert that `lock.readerState('github')` still holds the new holder's write; that is the test that fails before the fix. Also add a takeover that lands after the fence, inside `afterAnswer`. That test fails under the plan's proposed condition and passes under the fresh-check rule, which is why the amendment matters. Also add a takeover on a pass that throws (no fold attempted).
- Slice 2: "59 minutes old answers delta" passes before the fix, so it is a guard and not a red test. That is acceptable as a pair. Add these tests:
  - No recorded plain listing (process start) answers `full`.
  - A plain listing that failed or was partial (`whole: false`) does not move the recorded time, so the next tick asks again rather than trusting the delta for another hour.
  - A delta-trouble fallback to `full()` that answers whole does move the time.

## 3. What can go wrong when this ships?

- Nothing destructive. The merged set holds slices or releases them to `queuedHasLanded`, and the reader state is display and cadence only.
- Budget: one extra `pr-list --state merged --limit 500` per hour. On GitHub that is one GraphQL page set, negligible against 5000/h. The plan states this correctly.
- Recording: the plan says "fleetd's tick records the time" without saying where. An in-memory value resets on restart, which errs to `full` and is safe. A persisted value would need its own file and its own writer, which is not worth it. The plan should say in-memory, and should say the time moves only on a whole plain answer.
- Coverage limit the plan should name: `gh pr list --state merged` without `--search` orders by creation, not by merge time. The "newest 500" are the 500 most recently *created* merged PRs, so a long-lived PR is outside it. That is unchanged from today's full path and does not block the plan. The Summary's "within the hour" should still be qualified to "a PR among the newest 500 merged".
- The two-part fence condition leaves the race described in §1 open. Of everything here, this is the one correctness issue.

## 4. Open question

`[question-whole-age]`: one hour is a reasonable default, and the cost argument is right. I agree with the recommendation. A measured search-index delay would only tighten it.

## 5. Required amendments

1. **Design › Approach, first bullet, and Slice 1:** replace "the fence decides the publish … or where no write was attempted and a holder check …" with: "`fleetPrs` re-reads the lock's holder (`fenceFold`) immediately before `writeReaderState` and publishes only where this process still holds it; the heartbeat stays unfenced because it is liveness, not holdership." Drop the change to `refreshPrs`'s return value.
2. **Slice 1 tests:** name `packages/fleet/test/unit/fleet-pr-index.test.ts`. Add a takeover after the fold (during `afterAnswer`) and a takeover on a throwing pass, each asserting that the reader-state file is untouched.
3. **Motivation:** add that #2724's heartbeat half is obsolete since `:312`, and why.
4. **Design › Approach, second bullet:** state that the plain-listing time is held in memory, moves only on a whole plain answer, and a missing time answers `full`. State that the hourly listing corrects the tick's merged set only, writes no index, and leaves the store's OPEN row until `prWindowFor`'s daily read. Qualify the Summary sentence accordingly.
5. **Slice 2:** rewrite `mergedSetWindowFor`'s doc (`known-pr.ts:197-215`), which currently argues against an age bound, and update CLAUDE.md's *One consumer reads a complete store plus a host delta* paragraph with the hourly bound. Add tests for an absent time and for a failed plain listing.
