# Correctness juror

Position: amend

Lens: correctness against `origin/main` at `f2cf27e5f` (contains the plan's cited `13bfe341f`). The date guard is the right rule, but the plan puts it at one of four places where fleetd reads a reused branch name as merged. In production the other three still answer `landed`, so the slice still never starts after this slice merges. The fails-first test passes only because the fixture's `queuedHasLanded` answers what production does not.

## (a) Is the defect stated truly?

Yes, for the line it names. Every citation checks out:

- `packages/fleet/src/shared/queue-reading.ts:400` unions `listing.merged`, `indexMergedHeads(rows)` and the foreign keys into one global `merged` set.
- `packages/domain/src/rules/known-pr.ts:60` `indexMergedHeads` filters on `isMergedRow` only (`:47`: state `MERGED`, not draft). It reads no `mergedAt` and no plan.
- `queue-reading.ts:441` hands `new Set([...merged, ...provenFor(plan)])` to `queueOfPlan` for every plan.
- `registryd-main.ts:888-930` `subjectProvenOf` proves a branch only where `refs.contains(match.sha, added)` answers `no`.
- `known-pr.ts:187` `indexSettlesBranch` compares `headSha` against a ref tip.
- `registryd-main.ts:1251` unions `indexMergedHeads(store?.rows ?? [])` into the delta listing.

The statement leaves out three more readings that answer the same question by head name. Each one defeats the fix (see (b)). The Motivation says the host listing holds "the newest 500 merged PRs". On Bitbucket the limit is 50 (`registryd-main.ts:1173`).

## (b) Does the Approach fix the defect without a new defect?

No. After the change, a reused `bug/x` with an old MERGED row still reads `landed` through each of these paths:

1. **The delta listing, which runs on most ticks.** `mergedBranches` (`registryd-main.ts:1157-1253`) returns `merged = {...deltaHeads, ...indexMergedHeads(store.rows), ...carriedHeads}` with `whole: true` on the delta path. `mergedSetWindowFor` (`known-pr.ts:258-266`) picks `delta` whenever the store is complete and the last whole listing is under an hour old. So on about 59 of 60 ticks, `listing.merged` already holds every index head, and `queue-reading.ts:400` puts it back into the global set. The plan's `[question-listing-union]` recommends leaving this alone "in this slice". That leaves the fix inactive in steady state. This is not a separate exposure to measure later; it is the same defect.
2. **`landedWithoutListing`'s own index source.** When the listing is not whole, `queue-reading.ts:678-720` calls `knownPrFor(rows, branch)` and `landedSource(false, known)`. `knownPrFor` (`known-pr.ts:275-283`) sets `indexMerged` for any merged row on the head, and `landedSource` (`:292`) then answers `'index'`, which the walk turns into `answer = 'landed'` and `merged.add(branch)`. `[decision-per-plan-set]` changes only the `merged` set this walk receives. The `knownPrFor` path still settles from the undated row.
3. **The merge memo behind `queuedHasLanded`.** `[decision-unread-asks-host]` says the branch "reaches `queuedHasLanded` as any unsettled branch does". In production fleetd builds `mergeMemoOver(memoHost, settledMergedHeadsFrom(...))` (`registryd-main.ts:3489`) and passes it to `queueWorldForRepo` (`:3491`). `queuedHasLanded` calls `queuedHasLandedOf(askMerged, …)` (`:1306`, `:1111`). `mergeMemoOver` (`:703-722`) answers `merged` with no host call for any head in `indexSettledMergedHeads(rows)` (`:737`), which is the same undated set. So the question the plan sends the branch to answers `landed` from the same old row. Approved PR #4101 keeps this behaviour ("A branch the index settles as merged is answered `merged` with no call and no hold") and adds reuse of a `merged` reading at any age.
4. **The host itself.** Suppose the memo is bypassed. `plot-host.sh pr-merged` is documented as "has ANY PR for this branch merged?" (`skills/plot/scripts/plot-host.sh:71`), and `handOverWorldForRepo` asks `host.prMerged(branch)` (`registryd-main.ts:1388`). The old PR merged, so the host answers `merged`, the queue reads `landed`, and the hand-over refuses. The plan assumes the host can tell a reused name from a landed one. By head name it cannot.

New behaviour the plan does not name:

- `claimReadingsOf(based, merged, …)` (`queue-reading.ts:493`, `:551-600`) skips orphan and dead claim readings for every branch in `merged`. Taking index heads out of the global set changes which branches get those readings and `commitSubjects` calls, and the plan says nothing about it.
- `subjectProofOf` excludes `merged` heads (`queue-reading.ts:641-650`). Once index heads leave that set, they go to `subjectProven` and pay ancestry tests. This is correct but costs more, and the plan does not count it.
- On Bitbucket, a row's `mergedAt` is the `updated_on` of the first listing that stored the row (`packages/fleet/src/shared/pr-refresh.ts:1123-1129`). So it is an upper bound, and it errs toward settling, which is the wrong direction for this guard. A store first built after the plan existed dates every old row after the plan. The plan claims the bound "errs toward asking the host", and that holds only for GitHub.
- `[question-date-precision]` misreads the walk. `planAdditions` runs `git log <ref> --diff-filter=AR` with no `--first-parent` (`packages/domain/src/adapters/refs/refs-git.ts:1163-1168`). It returns the adding commit on the idea branch, with that commit's committer date, not the merge date. A rebase moves that date later. The plan's conclusion (keep the adding commit) still holds, but the text should say what the walk reads.

The layering is sound. A domain rule, a `Refs` port method, a world method wired in `registryd-main.ts`, and a controller that spawns nothing all follow "The Layering Rule". `indexMergedHeadsSince` belongs in the domain package and must be an arrow function.

## (c) Are the slices and tests sufficient and fails-first?

The domain test for `indexMergedHeadsSince` and the refs-adapter test for `planAdditionDates` fail first because the exports are missing, and they are sufficient for those units. The decisive test is "an index row for bug/x merged before the plan was added leaves the slice claimable and asks queuedHasLanded once". It fails first in a fixture world. It passes after the change only if the fixture's `listing.merged` leaves out the index head, which the production delta path never does, and the fixture's `queuedHasLanded` answers `not-landed`, which production's memo and host never do for a reused name (paths 1, 3 and 4 above). No test drives `landedWithoutListing` with `whole: false` and an old row, which is path 2. So the suite can go green while the user-visible defect stays: the slice is never handed over. No test asserts the end state "the slice reaches hand-over".

## (d) Amendments before approval

1. Put the delta union in scope. Remove `indexMergedHeads(store?.rows ?? [])` from `mergedBranches`' delta set (`registryd-main.ts:1251`) and let `readQueue`'s per-plan dated set supply the index heads. Alternatively, carry the rows' `mergedAt` through `MergedListing` so `readQueue` can date them. Close `[question-listing-union]` with that answer, and add a test that a `kind: 'delta'` listing does not settle a reused name.
2. Date-guard `landedWithoutListing`'s index source. Either pass the plan's date into the `knownPrFor` / `landedSource` decision so `indexMerged` counts only dated rows, or remove the `'index'` arm there and rely on the per-plan set. Add a `whole: false` test with an old row that expects not `landed`.
3. Date-guard the memo's settled heads. `settledMergedHeadsFrom` / `mergeMemoOver` (`registryd-main.ts:703-737`) must not answer `merged` for a head whose only merged rows predate the plan. One way: `queuedHasLanded` takes the plan date. Another: the queue skips the memo's index shortcut for a branch that the per-plan set left out. Coordinate with #4101, whose memo reuses a `merged` reading at any age.
4. Give the host question a date. `pr-merged <branch>` answers for any PR on the head. Read `pr-merged-heads`, or a `pr-list --branch <b> --state merged` with `mergedAt`, and compare it against the plan's adding date through the same domain rule. Apply this both in `queuedHasLanded` and in the hand-over's fresh check (`registryd-main.ts:1388`). Otherwise the hand-over refuses what the queue now offers.
5. Add an end-to-end test over `queueWorldForRepo` with the real memo wiring and a host fixture whose `prMerged('bug/x')` answers `merged` from an old PR. The slice must read claimable and not `landed`, and pass the hand-over check. That test fails before the change and would also fail after the plan as written.
6. State what `claimReadingsOf` and `subjectProofOf` receive once index heads leave the global set, and what that costs in calls per tick.
7. Correct `[question-date-precision]`. The walk returns the idea-branch adding commit's committer date, not the merge date. Also note that Bitbucket's `mergedAt` is a first-seen `updated_on` upper bound that errs toward settling, and either accept that by name or guard against it.
8. Fix the Motivation's "newest 500" to "500 on GitHub, 50 on Bitbucket".
9. If amendments 3 to 5 make one slice too large, split it: the dated rule and port first, then the readings (listing, walk, memo, host) as a second slice. The current note that the pieces "are each unreadable without the others" is an argument to include paths 1 to 4, not to stop at one.

## Evidence

Read: the plan file in this worktree (HEAD `04da010e0`), plus `git show origin/main:` of these files:

- `packages/fleet/src/shared/queue-reading.ts`: lines 1-760, in particular 340-505 and 540-720
- `packages/domain/src/rules/known-pr.ts`: 40-100 and 255-330
- `packages/fleet/src/server/entry/registryd-main.ts`: 670-760, 870-935, 1015-1050, 1085-1120, 1150-1320, 1388 and 3484-3500
- `packages/domain/src/ports/refs.ts`: 750-800
- `packages/domain/src/adapters/refs/refs-git.ts`: 1155-1200
- `packages/domain/src/workflows/plan-walk-cache.ts`: 370-400
- `packages/domain/src/entities/pr-index.ts`: `mergedAt` field
- `packages/fleet/src/shared/pr-refresh.ts`: 1110-1135
- `skills/plot/scripts/plot-pr-merged.sh`
- the `skills/plot/scripts/plot-host.sh` `pr-merged` usage line

Also read `gh pr view 4101` (state MERGED, plan files only) and `gh pr diff 4101`, filtered for memo and settled-head decisions.

Ran:

- `git fetch -q origin main`
- `git merge-base --is-ancestor 13bfe341f origin/main`, which answered contains
- `git grep` for `mergedBranches()`, `mergeMemoOver(`, `settledMergedHeadsFrom`, `planAdditions` and `mergedAt` on `origin/main`
- a read-only `node -e` over this clone's `.git/.plot/state/index/github.json`: v9, 1013 rows, 983 merged non-draft rows, all 983 with a parseable `mergedAt`, and two heads with more than one merged row (`changeset-release/main` with 18, `sprint/card-alignment` with 2)

No unit tests ran, and `test:e2e` did not run.
