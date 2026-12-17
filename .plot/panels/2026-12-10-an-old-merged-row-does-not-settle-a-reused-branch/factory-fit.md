# Factory-fit juror: an-old-merged-row-does-not-settle-a-reused-branch

Position: amend

An unattended agent can build the slice as written in one PR, and every listed test can go green. In production the reused branch still reads `landed`, because the slice routes it to two other readings that answer by branch name: the tick's merge memo and the host's `pr-merged`. The plan also misses three more name-only paths and one approved plan that widens one of them. The diagnosis holds. The Approach needs amendments before an agent can implement it from the plan alone.

## (a) Defect statement against origin/main

The plan states the defect truly. `origin/main` is at `f2cf27e5f`. Since the cited `13bfe341f`, no commit has changed `queue-reading.ts`, `registryd-main.ts`, `known-pr.ts` or `ports/refs.ts`, so every cited line still holds:

- `packages/fleet/src/shared/queue-reading.ts:400` unions `listing.merged`, `indexMergedHeads(rows)` and the foreign keys into one global `merged` set. `:438-446` passes `new Set([...merged, ...provenFor(plan)])` to `queueOfPlan` for every plan.
- `packages/domain/src/rules/known-pr.ts:60` `indexMergedHeads` filters on state and draft only. It reads no `mergedAt` and no plan.
- `packages/fleet/src/server/entry/registryd-main.ts:888-930` `subjectProvenOf` proves a branch only where its merge is not contained in the plan's adding commit, from `refs.planAdditions` (`:903`).
- `registryd-main.ts:1251` unions `indexMergedHeads(store?.rows ?? [])` into the delta listing.

The statement leaves out three more name-only readings. Each one alone makes the reused branch read `landed`:

1. **The tick's merge memo.** `queueWorldForRepo` gets `mergeMemoOver(memoHost, settledMergedHeadsFrom(...))` (`registryd-main.ts:3489-3491`). `queuedHasLanded` is `queuedHasLandedOf(askMerged, ...)` (`:1306`). The memo answers `merged` with no host call for every head in `indexSettledMergedHeads(rows)` (`:713-714`, `:733-738`). A claimable slice has no PR, so it has no `OPEN` row, and the old row settles it.
2. **The host's own question.** `pr-merged` answers "did the host merge ANY PR for this branch?" (`skills/plot/scripts/plot-pr-merged.sh:2`). A reused name with an old merged PR answers `merged` on the host too.
3. **The number lookup's index source.** `landedWithoutListing` (`queue-reading.ts:678-720`) calls `knownPrFor(rows, branch)` and `landedSource(false, known)`. Where any merged row exists, it answers `'landed'` with no call (`known-pr.ts:275-296`). It runs on every tick whose listing is not whole, and it asks exactly the queued slice's branches (`blockingBranches`, `known-pr.ts:323`).

## (b) Approach

The Approach does not fix the defect in production, and an unattended agent would ship a green PR that changes nothing for the reported case:

- **`[decision-unread-asks-host]` hands the branch to a reading with the same defect.** The plan says that the branch "then reaches `queuedHasLanded` as any unsettled branch does". In production that is the memo (finding 1), which answers `merged` from the same old row. Approved plan #4101 keeps this on its branch: `origin/bug/fleetd-reuses-a-not-merged-reading` still holds `set.has(branch) ? answered('merged') : readingOf(branch)` in `mergeMemoOver`, and per its `[decision-memo-holds]` the memo keeps a `merged` reading at any age. Past the memo, `pr-merged` answers by name (finding 2). The slice's queue test passes only because `queue-reading.test.ts` fakes `queuedHasLanded`.
- **`[question-listing-union]` decides the defect on most ticks, so it blocks.** The plan recommends leaving `registryd-main.ts:1251` alone. On every delta tick (all ticks within the hour after a whole listing), `listing.merged` already holds every merged row's head, and `readQueue` unions it globally, so the per-plan set gains nothing. Approved plan `docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md` (`[decision-fresh-store-answers]`, slice `bug/the-merged-set-reads-the-fresh-store`, same sprint) makes the tick's merged set "the store's MERGED heads (`indexMergedHeads`) plus the carried heads" with no host call. After it lands, the global listing is the whole index on most ticks. The subject plan does not name this plan.
- **`[decision-per-plan-set]` does not say how `landedWithoutListing` changes.** That function mutates one shared `merged` set (`merged.add(branch)`, `:717`), and readQueue reads its `answered` map by branch, not by plan (`:453`). A per-plan set needs both keyed by plan, and finding 3's `landedSource` index source needs the same date guard. Without this, an agent decides the design itself.
- **The Bitbucket `mergedAt` bias points the wrong way.** `pr-refresh.ts:1123-1129` stores Bitbucket's `mergedAt` from `updated_on` at first store, which can be later than the real merge. Then an old merge can read as later than the plan, and the guard settles on it. The plan claims that the bound "errs toward asking the host", which holds only for GitHub. On this machine's GitHub store, all 983 merged rows carry `mergedAt` (measured below), so the GitHub side has the field it needs.
- **`indexMergedHeadsSince` removes heads with an `OPEN` row.** The current queue union does not do that. The change is safe in direction, but the plan does not list it in the Changelog.
- The port addition is a sound precedent (`planAuthors`, the same `--diff-filter=AR` walk, `refs-git.ts:1163-1177`).

## (c) Slices and tests

- **Size.** One slice is right for the code it names, but the builds list understates the touch set. Adding a `Refs` method breaks every literal `Refs` implementation. `cachedRefs` in `packages/domain/src/workflows/plan-walk-cache.ts:311` and `:392` (which must cache it), `packages/board/src/server/board.ts` and test stubs in `packages/board/test/unit/plan-estate-once-per-head.test.ts`, `card-counts-a-merged-foreign-slice.test.ts`, `packages/fleet/test/unit/walk-fake.ts` and `packages/domain/test/plan-walk-cache.test.ts` all implement `planAuthors`, the nearest precedent. Typecheck finds them, so this is not blocking. Naming them keeps the slice from looking larger than planned mid-run.
- **Fails-first.** The domain and adapter tests fail before the change, because the exports are missing. The queue test fails first only against a fake world, and nothing proves the defect through the production wiring (finding 1). No test covers the listing path that does not answer whole (finding 3), or a delta-tick listing that carries the old head (the `:1251` union).
- **Test file.** The adapter test has no file named. `planAdditions` is tested in `packages/domain/test/refs-fixture-reads.test.ts:183-211`, and no `refs-git` test of `planAdditions` exists. The plan needs to name which file gets the git-adapter test.
- **Order.** The slice carries no `<!-- waits: -->` arrow. The stated order (#4101's branch first) is prose, and an unattended fleet would dispatch both slices at once. The branch `bug/fleetd-reuses-a-not-merged-reading` exists on origin with work and no PR yet. `bug/the-merged-set-read-names-its-window` and `bug/the-merged-set-reads-the-fresh-store` also edit `mergedBranches` in `registryd-main.ts` and `mergedSetWindowFor` in `known-pr.ts`, and the plan does not order against them.
- **Open PR collisions.** None. Of 14 open PRs, none touches `queue-reading.ts`, `registryd-main.ts`, `known-pr.ts`, `ports/refs.ts`, `refs-git.ts`, `refs-fixture.ts` or `plan-walk-cache.ts`. The collisions are with approved, started plans whose branches have no PR yet (above).

## (d) Amendments

1. Extend the guard to the memo. `settledMergedHeadsFrom` or `queuedHasLandedOf` must not answer `merged` from an index row dated before the plan, or the queue must not send a branch to the memo when the index's only merged rows predate its plan. Say which one, and say how this joins #4101's held `merged` reading, which the memo keeps at any age.
2. Decide the host question for a reused name. `pr-merged` answers for any PR on the head. Either the queue asks a dated question (the host's newest merged PR's `mergedAt` against the plan's date), or the plan states that a reused name holds as `already-merged` until a person acts, and narrows the Changelog claim "no longer inherits an older merge" to what ships.
3. Close `[question-listing-union]` inside this plan. Carry dated heads (head with `mergedAt`) through `MergedListing`, or keep index heads out of `listing.merged` and let `readQueue` add them per plan. Cover the delta path (`registryd-main.ts:1251`) and the `kind: 'store'` path that `the-merged-set-reads-the-fresh-store` adds.
4. Specify `landedWithoutListing`: a per-plan `merged` set and a per-plan `answered` map, and `knownPrFor`/`landedSource` reading the index source only for rows dated after the plan.
5. Add `<!-- waits: bug/fleetd-reuses-a-not-merged-reading -->` and `<!-- waits: bug/the-merged-set-reads-the-fresh-store -->` to the slice line, and name the second plan in Notes as a coordination partner.
6. Add a fails-first test through production wiring: `queueWorldForRepo` with `mergeMemoOver(..., settledMergedHeadsFrom(...))` over a store fixture whose only `bug/x` row merged before the plan's adding commit. Assert the slice reads claimable. Add one test on a listing that is not whole and one on a delta tick.
7. State the Bitbucket bias. Bitbucket `mergedAt` comes from `updated_on` (`pr-refresh.ts:1123-1129`), and an old merge whose row was first stored after the plan reads as dated after the plan. Accept it with a test, or bound it.
8. Name every `Refs` implementer in the builds list (`cachedRefs`, `board.ts`, the board, fleet and domain test stubs), and name the test file for `planAdditionDates` (`refs-fixture-reads.test.ts` for the fixture, plus the file for the git adapter).
9. Correct `[question-date-precision]`. `git log --diff-filter=AR` on `origin/<default>` walks the plan branch's own commits, so a merge-commit PR takes the idea commit's committer date, not the merge date. State which date the walk answers, and check it against one estate plan.

## Evidence

Read: the subject plan (worktree HEAD `04da010e0`), `docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md` and `docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md` on origin/main, `docs/plans/active/` on origin/main, `queue-reading.ts` (`1-260`, `330-470`, `600-780`), `known-pr.ts` (`40-140`, `260-350`), `registryd-main.ts` (`690-760`, `870-930`, `1020-1050`, `1100-1120`, `1150-1320`, `1360-1395`, `3489-3491`), `ports/refs.ts:750-790`, `refs-git.ts:1155-1185`, `plan-walk-cache.ts:370-400`, `pr-refresh.ts:1116-1130`, `pr-index.ts:83`, the `plot-pr-merged.sh` header.

Ran (read-only):

- `git fetch -q origin main` and `git log 13bfe341f..origin/main` on the four cited files (no commits).
- `git show origin/main:<path>` for each file above.
- `git grep` for `planAdditions`, `planAuthors:` and `Refs` implementers.
- `git diff --stat` and `git diff origin/main...origin/bug/fleetd-reuses-a-not-merged-reading` (the memo still answers `merged` from settled heads), and `git ls-remote` for the three related branches.
- `gh pr list --search "Plan:" --state open` (11 plan PRs) and `gh pr list --state open --json files`, plus `gh pr diff --name-only` for #4104, #4108, #4111, #3943 and #4107 (no file overlap).
- A `node -e` read of `.git/.plot/state/index/github.json`: v 9, 1013 rows, 983 merged, 983 with `mergedAt`, two heads with more than one merged PR (`changeset-release/main` and `sprint/card-alignment`).

No tests ran.
