# Operator lens

Position: amend

Lens: the person who runs a board and a fleet on GitHub and on Bitbucket.

What I read: the plan; issues #2724 and #2739 (bodies; the only comments are the plan-link comment); `packages/fleet/src/shared/fleet-clock.ts:291-337`; `packages/fleet/src/shared/pr-refresh.ts:374`, `:1440-1520`, `:1770-1810`; `packages/domain/src/rules/known-pr.ts:160-228`; `packages/domain/src/rules/pr-index.ts:470-520`; `packages/fleet/src/server/entry/registryd-main.ts:1135-1205`; `packages/fleet/src/shared/queue-reading.ts:360-400`, `:639-670`; `packages/board/src/server/fleet.ts:3010-3040`, `:3176-3186`; `skills/plot/scripts/plot-host.sh:4340-4440`, `:1330-1420`, `:2595-2633`. What I ran: `gh issue view`, `grep` and `sed` only. I ran no test and no fleet.

## 1. Does the plan solve the stated problem?

**Publish fence (#2724).** Yes, in substance. The code matches the plan: `fleetPrs` calls `writeReaderState` (`fleet-clock.ts:324-332`) after `refreshPrs` with no holder check, and the new holder adopts a published state while `state.prAt === null` (`:315-317`). The first MEDIUM of #2724 is fixed on this branch: the heartbeat runs before the `held` return (`:312-313`).

What the operator sees today: the board reads `prError`, `prNextAt` and `prAt` from the reader state (`board/src/server/fleet.ts:3026`, `:3179-3183`). An old holder that lost the lock overwrites these fields. The board then shows the old process's error or cadence, and a "PR read N ago" age that is not the age of the store the board serves. The fix removes that. "Board impact: none visible" is correct for the change, but the bug itself is visible on the board. The Motivation can say that.

**Gap in the fence rule.** The plan publishes "where the fence did not refuse". Between the fence and the publish, `refreshPrs` runs `refreshForeignPrStore` (`pr-refresh.ts:1784`), which can ask the host `prState` once for each PR. The lock can move during those calls. A fence that passed earlier then lets a stale publish through, which is the same defect in a smaller window. The publish needs its own holder check immediately before `writeReaderState`, whatever the fence answered.

**Merged-set age (#2739).** The plan solves the merged-set consumer, but it does not touch the cause, and the cause also hits the store. I confirmed two points:

- The store's own delta also asks GitHub search. `prWindowFor` returns `since: held.watermark` with **no** overlap (`pr-index.ts` delta branch), and the open half and the terminal half both carry `--since`, so both become `--search "updated:>…"` (`plot-host.sh:4359`, `:4426-4434`). A merge that search misses therefore stays out of `github.json` until the daily full read. Where the store held the PR as OPEN, its row stays **OPEN** for up to 24 h.
- What the operator sees after this plan ships: fleetd's merged set catches the merge within an hour. The board's Delivery tab still reads the store, so it can show the merged PR as open for up to 24 h. `indexSettledMergedHeads` refuses a branch that has an OPEN row, so the merge memo and the idle pass keep asking `pr-merged` about it, once per 10 min under `idleMergeReusable`. The merge arm can also select the stale OPEN row and pay a refused `mergeAt` on every pass. The plan's changelog says the merge is seen "within one hour". That is true for the queue and not for what the operator looks at.

**Mitigation the plan does not mention.** `subjectProofOf` (`queue-reading.ts:639-648`) settles a refless branch from its host merge subject. On a GitHub repository that uses merge commits (this one), a missed merge is often settled for the queue without the listing. A squash-merge or rebase-merge repository has no such subject, and the 24 h hold hits it in full. The Motivation must say this, because it decides how often an operator meets the bug.

**Bitbucket.** The premise is GitHub-specific. `bb_window_listing` asks the REST endpoint with `q=… updated_on>="<since>"` (`plot-host.sh:1345`, `:1371`). That is a query against Bitbucket's own data, not a lagging search index, and the window is inclusive. On Bitbucket the hourly full listing therefore buys nothing, and it costs at most a few requests per hour (limit 50, `registryd-main.ts:1153`). That is harmless. "GitHub-only in effect" is correct, and the Notes should give this reason.

## 2. Slice split

The two slices are independent and each can land alone. The test the plan names for each slice fails before its fix.

- Slice 1: the named test (`fenceFold` answers false, and the reader-state file stays as the new holder wrote it) fails today. Add a second test for a fence that passes, a lock taken during the foreign-store step, and no publish after it. Today that test fails, and after the plan as written it still fails.
- Slice 2: the tests at 59 and 61 minutes fail today, because `mergedSetWindowFor` takes no age input (`known-pr.ts:222`). The registryd tick test is the one an operator cares about, and it is correctly included.

## 3. What can go wrong when this ships

- **Nothing destructive.** Neither slice deletes, merges or flips a phase. The merged set only holds or promotes a queued slice (CLAUDE.md, *One consumer reads a complete store plus a host delta*), and a promotion needs a real merged row.
- **Restart behaviour is not stated.** "fleetd's tick records the time of each plain listing" does not say where. If the time is held in memory, every fleetd start asks the full listing on its first tick. That is safe, and it matches the code before #2738. The plan must say that an unknown age answers `full`.
- **The plain listing has a reach limit.** It returns the newest **created** 500 merged PRs on GitHub (`plot-host.sh:2611`, "newest-created first, as `gh pr list` does") and 50 on Bitbucket. Search may also miss a PR that was created further back than that and merged now. The hourly listing does not catch such a PR either, and the store's daily full read stays its only path. This is rare and acceptable, but it must be named as a limit and not claimed as fixed.
- **Request budget.** On GitHub, "one call per hour" is one `pr-list` question but about 5 pages of 100. Before #2738 the tick made this call 60 times an hour, so the cost of one an hour is negligible on both hosts.
- **The tick line cannot tell the cases apart.** A scheduled hourly full read and a fallback after a failed delta both print `merged-set=whole` (`registryd.ts:817`). The operator then cannot tell whether the delta is failing. The scheduled read needs its own kind, for example `whole(aged)`.
- **Interaction with the documented rule.** The TSDoc of `mergedSetWindowFor` (`known-pr.ts:196-214`) says the rule "asks nothing about age at all … takes no `now`". The CLAUDE.md paragraph *One consumer reads a complete store plus a host delta* describes no age bound. Both become false when slice 2 lands. The plan's board-impact note claims no docs change.

## 4. Open questions

`[question-whole-age]`, recommended answer one hour: I accept it. For the operator, the cost of any bound between 15 and 60 minutes is noise: 4 to 20 GitHub requests per hour against 5000, and about one Bitbucket request per hour where it buys nothing. One hour is reasonable. This sprint runs unattended, and on a squash-merge repository a dependent slice can still sit idle for up to an hour after its prerequisite merged. 15 minutes costs about the same. Fix the cost figure to "about 5 requests per hour on GitHub, about 1 on Bitbucket". Keep the measurement sentence. The answer needs no change to proceed.

One question is missing: should the store's own delta get the same bound? See amendment C.

## 5. Required amendments

A. **Design › Approach, "The fence decides the publish", and slice 1's tests.** Replace the two-branch condition with one rule: `fleetPrs` publishes the reader state only where a holder check made immediately before `writeReaderState` still answers this process, and never where the fence refused. Add a test in which the lock moves after a passing fence (during `refreshForeignPrStore`) and the reader state stays as the new holder wrote it.

B. **Design › Approach, "The merged set has an age bound", and slice 2.**
- State where the plain-listing time lives and that a missing time answers `full`.
- Give the scheduled full read its own tick-line kind.
- Add the rewrite of the `mergedSetWindowFor` TSDoc and one sentence in the CLAUDE.md paragraph *One consumer reads a complete store plus a host delta* (and regenerate `AGENTS.md`) to slice 2's scope.
- Name the reach limit (newest-created 500 on GitHub, 50 on Bitbucket).

C. **Motivation and Notes › Scope.**
- State that the store's own delta has the same search gap: no overlap, and the OPEN row stays stale for up to 24 h, which the board shows. Either file it as an issue and name the issue here, or add a third slice for the store's window.
- Correct the Changelog line so that it claims the queue's merged set, not the board.
- Name the merge-subject mitigation and the Bitbucket reason ("the REST `q=` window is not a search index").
