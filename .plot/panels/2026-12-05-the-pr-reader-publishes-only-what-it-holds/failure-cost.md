# Juror: failure-and-cost lens

Position: amend

## What I read and what I ran

Read: the plan; issue bodies #2724 and #2739 (`gh issue view --json body`; the `--comments` output holds only the plan-link comment); `packages/fleet/src/shared/fleet-clock.ts:250-376`; `packages/fleet/src/shared/pr-refresh.ts:1750-1830`; `packages/fleet/src/shared/recorded-pr-refresh.ts:100-140`; `packages/fleet/src/server/entry/registryd-main.ts:1135-1208`; `packages/fleet/src/shared/queue-reading.ts:360-400`; `packages/domain/src/rules/known-pr.ts:150-230`; `packages/fleet/src/shared/default-branch-world.ts:126-154`; `packages/domain/src/adapters/reader-lock/reader-lock-file.ts:480-510`; `skills/plot/scripts/plot-host.sh` grep for the `--since` paths. Ran only `grep`/`sed` to check the plan's line citations. Ran no tests. The cited lines match: heartbeat `fleet-clock.ts:312`, adoption `:316`, publish `:324`, overlap `known-pr.ts:173`, rule `:222`.

## 1. Does the plan solve the stated problem?

**#2724 (lost-lock publish): yes, mostly.** The diagnosis is right. `fleetPrs` calls `writeReaderState` (`fleet-clock.ts:324-332`) after `refreshPrs` and checks the holder nowhere in between, while `refreshPrs` fences only the store and the foreign-store writes (`pr-refresh.ts:1781-1785`). #2724's first MEDIUM is fixed as the plan says: the heartbeat now goes out before the `held` return and the gate (`:312`).

Other writes a lost-lock pass can make, checked one by one:
- Store fold and foreign store: fenced (`pr-refresh.ts:1781-1785`).
- Recorded-PR fold: fenced (`recorded-pr-refresh.ts:137`). The fence sits after the host calls, though, so a pass that already knows it lost the lock still spends up to `RECORDED_PR_ASK_CAP` = 5 `prState` calls on the shared token (`:125-135`) before the fence throws them away. That is a cost leak, not a wrong write.
- Default-branch file (board reader): `readerMainPass` checks `holdsLock()` first (`default-branch-world.ts:152`).
- `refreshRuns` (`afterAnswer`): in-memory only (`board/src/server/fleet.ts:1563ff`, `entry.runs = runs`).
- Issue index: fleetd-only, not lock-scoped. Out of scope.

After the fix, the reader-state file is the one remaining unfenced write, so the slice closes the defect apart from the residual check-then-write window below.

**#2739 (missed merge): no, as written.** The merged-set slice records only the *time* of the plain listing. The delta path builds its set from `deltaHeads ∪ indexMergedHeads(store.rows)` (`registryd-main.ts:1206-1207`), and the queue adds only `indexMergedHeads(rows)` and foreign keys (`queue-reading.ts:396`). The missed PR is absent from the store too: the store's own delta asks the same lagging search with the same 60 s overlap, and only `prWindowFor`'s daily full read repairs it. So the hourly plain listing puts the missed merge in the set for **one tick**, and the next delta tick drops it again. A slice that is not started on that exact tick (no free agent slot, another hold, a failed tick) waits another hour. The plan's own test ("appears in the merged set after the hourly plain listing") passes on that flicker. The Changelog line "includes a merged PR … within one hour" is not what the design delivers. Nothing else (plan walk, merge memo, board) sees the merge before the daily read either, because they all read the store.

## 2. Slices

The split is right: the two slices touch different files, each can land alone, and each names a failing-first test. Test gaps:
- Slice 1 tests only the `fenceFold → false` path. The "no write was attempted" branch (host failure, `allUnknown`, or a throw before the fence, during a takeover) is the second half of the design and has no test. Add one: the lock moves during a pass whose host call fails, and the reader-state file stays as the new holder wrote it.
- Slice 2 needs a test on the tick *after* the hourly plain listing: the missed head is still in the merged set (see the amendment).

## 3. Failure and cost

**Request cost of the hourly listing.**
- GitHub: one `gh pr list --state merged --limit 500` is one CLI call but about 5 GraphQL pages of 100. That is about 5 points an hour against 5000: negligible. The plan's "one call per hour" counts CLI calls, not requests, and should say so.
- Bitbucket: the limit is 50 (`registryd-main.ts:1152`), within the 3-request-per-refresh budget the comment there assumes. That is at most 3 requests an hour against 800 per token: negligible. Bitbucket's `--since` is a DB query (`updated_on>=`, `plot-host.sh:1345`), not a lagging search index, so on Bitbucket the bound buys nothing. GitHub's REST fallback (`plot-host.sh:2611-2626`, `sort=updated`) is also search-free. The bound pays only on the GitHub GraphQL `--search` path (`plot-host.sh:4359`). The cost is small enough that applying it to every backend for simplicity is acceptable, but the plan should state that it is deliberate.

**A failed or partial forced full is the real risk, and the plan does not guard it.** Today `if (window.kind === 'full') return full()` (`registryd-main.ts:1198`). A failed `full()` answers `merged: ∅, whole: false, failed: true` (`:1162-1168`). The queue then holds every slice behind an unlisted predecessor and drops to per-branch `landedWithoutListing` lookups (`queue-reading.ts:373-378, 397-399`), which spends more requests. So:
- An age-forced full that fails during throttling replaces a working delta tick with a failed tick, even though the delta would have answered.
- If the "last plain listing" time advances only on a whole answer, a throttled host gets a full attempt on **every** tick (about 60 an hour), each one failing and each one triggering the per-branch fallback. Load rises exactly while the host asks for less.
- If the time advances on any attempt, a single failure postpones the repair by an hour. That is acceptable.

**Restart.** The plan does not say where "the time of each plain listing" lives. In fleetd's memory, a restart reads null, and null must answer `full`: one extra listing per restart, which is fine. It must not live in the PR index: `pr-refresh.ts` is that file's one writer (CLAUDE.md, *One writer*), and the tick is not the reader-lock holder.

**Lock-takeover race.** A holder check right before `writeReaderState` still leaves a check-then-write window, because the lock offers no compare-and-swap on the reader-state file (`reader-lock-file.ts:483-496`, plain temp+rename). The leftover damage is small: a new holder adopts the stale state only while its `prAt` is null (`fleet-clock.ts:315-316`), and the stale state holds real host facts such as a backoff. The plan should name the window instead of implying the fix closes it. The plan's two-arm condition ("fence did not refuse, or no write was attempted and a holder check …") has the same window in the first arm: the fence passes, the fold runs (a local rename, but awaited), and the lock can move before the publish. One holder check immediately before the publish, on every path, is simpler and has a smaller window. It costs one local file read per beat.

**Interaction with other rules.** A merged head that slice 2 adds to the set is a terminal answer, and the index never says no, so carrying it is safe in the same way `indexMergedHeads` is. The tick's merged set starts no destructive action (CLAUDE.md, *One consumer reads a complete store plus a host delta*). A wrong or flickering answer holds or opens a slice, which is reversible.

## 4. Open question

`[question-whole-age]` One hour is an acceptable bound on cost (above). The recommendation assumes the plain listing's result lasts beyond its own tick, and as designed it does not. With the carry-over amendment below, one hour is right. Without it, no bound fixes the issue, because a shorter bound only makes the flicker more frequent.

## 5. Required amendments

1. **Design › Approach, merged-set bullet:** fleetd keeps the merged heads of its last whole plain listing in memory and unions them into every delta tick's set until the next plain listing replaces them. Merged is terminal, so carrying the set is safe. Add a registryd tick test: a head absent from the store and from the delta, present in the plain listing, is still in the merged set on the **next** delta tick. Correct the Changelog line to match. (Alternative with a wider effect: an hourly merged-only plain listing in `pr-refresh` folds its MERGED rows into the store under the reader lock and fence, so the plan walk, the merge memo and the board also see the merge. That changes the cadence of the one writer and needs its own reasoning.)
2. **Design › Approach, same bullet:** an age-forced plain listing that fails or answers partial falls back to the delta in the same tick and does not return the failed set. Record the attempt time on every attempt, so a throttled host gets at most one forced plain listing per bound. Add the test: a forced full fails and the delta answers, so the tick's set is the delta's and `whole` is true.
3. **Design › Approach, same bullet:** say that the time lives in fleetd's memory (null answers `full`), never in the PR index. Say that the cost is about 5 GraphQL requests an hour on GitHub and at most 3 an hour on Bitbucket, where the bound buys nothing.
4. **Design › Approach, fence bullet:** replace the two-arm condition with one holder check right before `writeReaderState` on every path (the fence result may short-circuit it). Name the remaining check-then-write window and why its effect is bounded. Skip `askRecorded` on a beat where the holder check answers another process, which saves up to 5 wasted `prState` calls.
5. **Slices › Publish fence, tests:** add the "no write attempted" case: the host call fails during a takeover, and the reader-state file stays as the new holder wrote it.
6. **known-pr TSDoc:** slice 2 must rewrite the `mergedSetWindowFor` doc (`known-pr.ts:192-208`), which says the rule "takes no `now`" and "costs nothing by staying narrow forever". The slice falsifies both statements.
