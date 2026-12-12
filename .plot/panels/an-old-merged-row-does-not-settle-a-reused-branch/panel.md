# Panel: an-old-merged-row-does-not-settle-a-reused-branch

Reconciled: `unanimous amend` (estate, contradiction, deliverable, cost). Shape juror: `amend`, `Shape: I` (see `shape-r1-panel.md`). Siblings: 7 named, 0 unread of those named; no sprint is active, so unfinished and queue-related plans served. Jurors read the plan and the code; none ran tests.

## What the four jurors share

All four reach `amend` on one finding: the slice guards the direct `indexMergedHeads(rows)` term at `queue-reading.ts:400`, and the same old row still reaches the queue by two other paths the slice leaves unguarded. A fifth juror (shape) did not look at those paths and named a different gap. Four jurors agreeing on one path is a shared reading, and the shared blind spot is the one the plan itself flagged: `[question-listing-union]` recommends "no, in this slice" and the plan does not weigh that the answer decides whether the bug is fixed.

## Findings

1. **Listing union bypass** (estate, contradiction, deliverable, cost). `mergedBranches` (`registryd-main.ts:1251`) unions `indexMergedHeads(store.rows)` into `listing.merged`, and `queue-reading.ts:400` folds `listing.merged` into the global set first. With a complete store the old row reaches every plan undated. Re-read by the moderator: confirmed at `queue-reading.ts:400`.
2. **Merge memo bypass** (contradiction, cost). `mergeMemoOver` answers `merged` from `indexSettledMergedHeads` (`registryd-main.ts:737`, `known-pr.ts:84`) with no date, so a reused name left out of the per-plan set still reads `landed` through `queuedHasLanded` and `sliceHasMerged`. The plan's claim "asks `queuedHasLanded` once" does not hold as written. Not re-read in full by the moderator; the call site at `:737` is confirmed.
3. **`subjectProvenOf` has no date guard** (contradiction). It proves a branch where `refs.contains(match.sha, added)` answers `no` (`registryd-main.ts:925`), an ancestry test on the merge sha. The plan's Changelog, Motivation and `[decision-plan-date]` say it has a date guard. Confirmed by the moderator.
4. **`landedWithoutListing` is called once with the global set** (deliverable; `queue-reading.ts:404`). A per-plan set needs a restructure the plan does not state.
5. **`[question-date-precision]` states the error direction wrongly** (contradiction). For a plain merge commit the adding commit is a branch commit with its original, possibly old, committer date, so an older merged row can pass the guard. Bitbucket `mergedAt` comes from `updated_on` (`pr-refresh.ts:1124`) and can post-date the plan (estate).
6. **Cost of `planAdditionDates`** (cost). The `git log --diff-filter=AR` walk took 0.63 s over 859 plans; `planAdditions` is cached by oid in the plan-walk cache and `subjectProvenOf` calls it uncached. A second uncached walk doubles the git cost per tick.
7. **Test gap** (deliverable, cost). The stubbed fleet tests pass while production still misreads, because they fake `mergedBranches` without index heads. A test must run through `mergeMemoOver` and `queueWorldForRepo`.
8. **Shape juror** (`Shape: I`): no `### Kept behaviour` list; `claimReadingsOf` (`:493`), `subjectProofOf` (`:401`, `:648`) and the `settled` check (`:565`, `:692`) also read the global set; equal-date, sprint-only plan and failed-read cases each need a test; `indexMergedHeadsSince` says `indexOpenHeads` "still" removes OPEN heads, which `indexMergedHeads` does not call.
9. **Docs list gaps** (deliverable, cost): no changeset, no `check-agents-md.sh --write`, `plan-walk-cache.ts:392` wrapper not listed, new `Refs` method widens every test stub.

## Disagreement

None between jurors on position. Open between the findings: whether the slice grows to cover the listing union and the memo, or shrinks its Changelog and plans them as second and third slices. The cost juror adds that the merge-memo change collides semantically, not only textually, with `bug/fleetd-reuses-a-not-merged-reading`. A person decides this; nothing was approved, rejected or moved.

## What each juror looked at

All four read the plan and read code at the cited lines; the cost juror also measured the git walk (0.63 s). None ran tests.
