# An old merged row does not settle a reused branch

> The queue folds every merged PR-index row into its merged set by head name alone, so a slice whose branch name an older, merged PR already used reads as landed and never starts; a merged row settles a plan's branch only when the host merged it after the commit that added the plan.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #1832
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- The queue reads a merged PR-index row as landed for a plan's branch only where the row's `mergedAt` is later than the commit that added that plan's file. A branch name reused by a new plan no longer inherits an older merge.
- A merged row with no `mergedAt`, or a plan whose adding commit was not read, settles nothing for that plan. The branch goes to the host question as before, and the index still never says `pr: 'none'`.
- The plan walk keeps its own guard (the row's `headSha` must equal the ref's tip). The queue gains a date guard. The merge-subject reading guards by ancestry (the merge commit must not be contained in the plan's adding commit), and an index row carries no merge commit, so the queue uses the row's `mergedAt` against the adding commit's date.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's fleet view reads the same queue reading; a slice that a reused name wrongly showed as `already-merged` shows as claimable. -->

## Motivation

Review finding #1550, a member of the umbrella #1832 ("Board reads: PR index, leader stream and brief indicator"), reviewed PR #1548 and found that since #1548 the queue folds every `MERGED`, non-draft index row into its merged set. The index holds the whole history, while the host listing it supplements holds the newest 500 merged PRs. A slice whose branch name an earlier merged PR used reads as merged, leaves the queue and is never dispatched. #1550 was closed in favour of #1832 with this finding still open.

Verified on `origin/main` at `13bfe341f` on 2026-12-10. The finding holds, and one line number moved:

- **The union has no guard.** `packages/fleet/src/shared/queue-reading.ts:400` builds `merged` from `listing.merged`, `indexMergedHeads(rows)` and the foreign store's keys. `indexMergedHeads` (`packages/domain/src/rules/known-pr.ts:60`) returns the head of every merged, non-draft row and reads neither `mergedAt` nor the plan.
- **The set is global and the plan is not.** `queueOfPlan` receives `new Set([...merged, ...provenFor(plan)])` for every plan (`queue-reading.ts:438-446`), so one old row settles the name for every plan that names it.
- **The subject reading has an ancestry guard.** `subjectProvenOf` (`packages/fleet/src/server/entry/registryd-main.ts:888`) proves a branch only where `refs.contains(match.sha, added)` answers `no` (`:925`), that is, where the merge is not contained in the commit that added the plan file, read from `refs.planAdditions`. It compares no dates. The index fold has no equivalent, and an index row names no merge commit to test.
- **The plan walk has a different guard.** `indexSettlesBranch` (`known-pr.ts:187`) settles a branch that has a remote ref only where a merged row's `headSha` equals the ref's tip. The queue reads claimable slices, which have no ref, so that guard has nothing to compare and the queue needs a date guard.
- **The same union exists in the merged listing.** `mergedBranches` in `registryd-main.ts:1251` unions `indexMergedHeads(store?.rows ?? [])` into the set that reaches `listing.merged`. The set carries heads only, so a per-plan date guard cannot apply there. See `[question-listing-union]`.

The rule that governs the fix is "A Decision Reads The Index" in CLAUDE.md: the index supplies `pr: 'MERGED'` only as a terminal answer, and a missing answer means *ask the host*. A row from before the plan existed is an answer about another PR.

## Design

### Approach

- **`[decision-row-guard]` One domain rule decides whether a merged row settles a plan's branch.** A new `rules/known-pr.ts` export, `indexMergedHeadsSince(rows, since)`, returns the heads of merged, non-draft rows whose `mergedAt` parses and is strictly later than `since`, with `indexOpenHeads` still removing a head that has an `OPEN` row. A row with no `mergedAt` or an unparseable one is left out. `indexMergedHeads` stays for the callers that hold no plan (the merged listing at `registryd-main.ts:1251`).
- **`[decision-plan-date]` The plan's creation date is its adding commit's committer date.** A new `Refs.planAdditionDates(ref, dir)` returns each plan file's path to the ISO committer date of the commit that first added it, from the same `git log --diff-filter=AR` walk as `planAdditions`, with `%cI` in place of the sha. The merge-subject reading uses the adding commit too (by ancestry, not by date), so the two guards use one definition of *the plan began here*. The fixture adapter gains the same method, and the `failing` list gains `planAdditionDates`.
- **`[decision-per-plan-set]` `readQueue` builds the merged set per plan.** The listing's heads, the foreign store's keys and the proven heads stay global or per plan as they are. The index's heads move from the global `merged` set to a per-plan set built from `indexMergedHeadsSince(rows, addedAt(plan))`. `landedWithoutListing` takes the same per-plan set, so the walk that answers by number reads the same heads as the queue.
- **`[decision-unread-asks-host]` An unread date settles nothing.** A plan with no adding commit in the walk, a failed `planAdditionDates` read and a row with no `mergedAt` each leave the index's heads out for that plan. The branch then reaches `queuedHasLanded` as any unsettled branch does. The index never says `pr: 'none'`, and it never settles on a row it cannot date.
- **`[decision-world-method]` The queue world gains one method.** `QueueWorld.planAddedAt(plans)` answers each plan file's date or `null` where the read failed, wired in `registryd-main.ts` beside `subjectProven` (`:1307`) from the same `refs` and the same `Refs.defaultBranch` reading. The controller calls the domain and spawns nothing, per the layering rule.
- **`[decision-test-reused-name]` The test builds the failing case.** An index row for `bug/x` merged on 2026-01-01 and a plan added on 2026-06-01 that names `bug/x`: the slice reads claimable. A row merged on 2026-07-01 for the same plan reads `landed`. The second case holds the guard from going too far.

### Open Questions

- [ ] `[question-listing-union]` Does the merged listing's own union at `registryd-main.ts:1251` need the same guard? Its set carries heads, not rows, and reaches every caller of `mergedBranches`, so a guard there needs the rows' dates carried through. The host's own listing has the same reused-name exposure for a PR in its newest 500. Recommendation: no, in this slice. Measure whether the queue still misreads a reused name after the queue guard, and plan the listing change on that reading.
- [ ] `[question-date-precision]` Is the committer date of the adding commit the right bound? A plan added in a PR merged hours after the plan branch's first commit takes the merge date, which is later than the plan's real creation. A reused-name PR that merged between the two reads as settled by an older row only if `mergedAt` is later than the adding commit, so the bound errs toward asking the host. Recommendation: keep the adding commit, as `subjectProvenOf` does.
- [ ] `[question-listing-union-bypass]` The queue folds `listing.merged` into its merged set before the per-plan guard (`queue-reading.ts:400`), and `mergedBranches` (`registryd-main.ts:1251`) puts every index head into `listing.merged` when the store is complete. With the recommendation of `[question-listing-union]`, the old row still reaches every plan and the slice's failing-case test passes only on a fixture that omits those heads. Either the slice carries the listing change (the set needs dates, or the index heads leave `listing.merged` for the queue's reading), or the Changelog narrows to the direct term and a second slice follows. — *Technical; raised by 4 of 4 lens jurors, round 1*
- [ ] `[question-memo-bypass]` `mergeMemoOver` answers `merged` from `indexSettledMergedHeads` (`registryd-main.ts:737`, `known-pr.ts:84`) with no date, so a reused name that leaves the queue's per-plan set still reads `landed` through `queuedHasLanded` and `sliceHasMerged`, and the claim "asks `queuedHasLanded` once" does not hold. `bug/fleetd-reuses-a-not-merged-reading` rewrites the same region. Does the memo take the same guard in this slice, in that plan, or in a third slice, and does the merge order change? — *Technical; raised by contradiction and cost jurors, round 1*
- [ ] `[question-date-precision-direction]` `[question-date-precision]` says the bound errs toward asking the host. That holds for a squash or rebase merge. For a plain merge commit the adding commit can be a branch commit with an old committer date, so an older row merged in between passes the guard, which is the unsafe direction. Bitbucket's `mergedAt` comes from `updated_on` (`pr-refresh.ts:1124`) and can post-date the plan for a stale row first seen late. Does the plan state both cases and test them? — *Domain; contradiction and estate jurors, round 1*
- [ ] `[question-per-plan-callers]` `landedWithoutListing` is called once with the global set (`queue-reading.ts:404`), and `subjectProofOf` (`:401`, `:648`), `claimReadingsOf` (`:493`) and the `settled` check (`:565`, `:692`) read it too. Which of them take the per-plan set, and does the plan list `plan-walk-cache.ts:392`? The plan has no `### Kept behaviour` list for these. — *Technical; shape and deliverable jurors, round 1*
- [ ] `[question-plan-dates-cost]` `git log --diff-filter=AR -- docs/plans` took 0.63 s over 859 plans on 2026-12-10. `planAdditions` is cached by oid in the plan-walk cache; `subjectProvenOf` calls it uncached (`:903`). Does `planAdditionDates` share one walk with `planAdditions` or cache by oid, so a tick runs one walk? — *Non-functional; cost juror, round 1*
- [ ] `[question-edge-case-tests]` The test list omits a `mergedAt` equal to the adding commit's date (the rule says strictly later), a failed `planAdditionDates` read apart from a plan with no adding commit, the sprint-only plan named in `[question-sprint-plans]`, and a test that runs through `mergeMemoOver` and `queueWorldForRepo` rather than a stub. `[decision-row-guard]` also says `indexOpenHeads` "still" removes an OPEN head, which `indexMergedHeads` does not call. — *Technical; shape, deliverable and cost jurors, round 1*
- [ ] `[question-docs-scope]` "Docs to update" names no changeset, no `./scripts/check-agents-md.sh --write` step for the AGENTS.md mirror, and no note that a new `Refs` method grows every test stub and fixture. — *Technical; deliverable and cost jurors, round 1*
- [ ] `[question-sprint-plans]` The queue reads plans on a `sprint/*` base too (`queue-reading.ts:358`). `planAdditionDates` walks `origin/<default>`, so a plan that exists only on a sprint branch has no date and settles nothing from the index. Recommendation: accept this, because the host question still answers, and name the case in the test.

## Slices

### The queue dates an index row against its plan

- `bug/an-old-merged-row-does-not-settle-a-reused-branch` — `readQueue` settles a plan's branch from an index row only where the row's `mergedAt` is later than the commit that added the plan; an undated row or plan settles nothing and the branch goes to the host question <!-- builds: indexMergedHeadsSince in packages/domain/src/rules/known-pr.ts, Refs.planAdditionDates in packages/domain/src/ports/refs.ts with its git adapter and fixture, QueueWorld.planAddedAt in packages/fleet/src/shared/queue-reading.ts wired in registryd-main.ts, the per-plan merged set in readQueue and landedWithoutListing --> <!-- tests: tests that fail before the change. packages/domain/test: indexMergedHeadsSince leaves out a row merged before since, keeps one merged after, leaves out a row with no mergedAt or an unparseable one, leaves out a head with an OPEN row, and leaves out a draft (fails before: the export is missing). packages/domain/test for the refs adapter: planAdditionDates answers the committer date of the first adding commit and follows a rename (fails before: the method is missing). packages/fleet/test/unit/queue-reading.test.ts: an index row for bug/x merged before the plan was added leaves the slice claimable and asks queuedHasLanded once; a row merged after the plan was added reads landed and asks nothing; a plan with no addition date and a row with no mergedAt each ask queuedHasLanded (fails before: the old row reads landed and the slice never queues). packages/fleet/test/unit/registryd-main.test.ts: planAddedAt answers each plan's date from the refs port and answers null where the read fails --> → TBD

## Notes

Created on 2026-12-10 from #1550, a member of #1832; `Issue:` names the umbrella, which stays open for its other members. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Coordination with `docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md`** (PR #4101, branch `bug/fleetd-reuses-a-not-merged-reading`). That plan rewrites `mergeMemoOver`, the idle pass and the comment above `queuedHasLanded` in `queue-reading.ts`, and this plan edits `readQueue` a few lines below it (`:400`, `:438`) and `registryd-main.ts` beside `queuedHasLandedOf` (`:1307`). No decision conflicts: that plan changes how long a host answer is kept, this plan changes which index rows count before any host answer is asked. **Merge order: `bug/fleetd-reuses-a-not-merged-reading` first, then this slice rebased on it.** The two slices touch adjacent hunks in two files, so the second to land resolves a textual conflict by hand, and the order puts the larger rewrite first. After this slice, a slice whose reused name no longer reads `landed` asks `queuedHasLanded` once, and that plan's memo bounds the cost of the question.

The fix is one slice because the rule, the port method and the per-plan set are each unreadable without the others, and the tests that prove the failing case need all three.

**Docs to update:** the TSDoc of `indexMergedHeads` (names the caller that holds no plan), `readQueue` and `landedWithoutListing` ("A MERGED INDEX ROW ANSWERS FOR NO CALL" becomes "A MERGED INDEX ROW DATED AFTER THE PLAN ANSWERS FOR NO CALL"); the CLAUDE.md "A Decision Reads The Index" section, which names no queue consumer of merged rows by date and must say the queue reads an index row only after the plan's adding commit.

**Proposed MoSCoW tier:** Should.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "questionHistory": [
    {"q": "Does the listing union bypass the per-plan guard?", "a": "open", "category": "technical"},
    {"q": "Does the merge memo bypass the per-plan guard?", "a": "open", "category": "technical"},
    {"q": "Which direction does the date bound err for a plain merge commit and for Bitbucket?", "a": "open", "category": "domain"},
    {"q": "Which callers of the merged set take the per-plan set?", "a": "open", "category": "technical"},
    {"q": "Does planAdditionDates share one walk?", "a": "open", "category": "nonFunctional"}
  ],
  "deferredItems": [],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": true},
    "domain": true,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": true, "scalability": false},
    "tradeOffs": false
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
