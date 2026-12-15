# An old merged row does not settle a reused branch

> A merged PR-index row settles a branch by head name alone, so a slice whose branch name an older, merged PR already used reads as landed: the queue never starts it, and the plan walk can deliver its plan. A merged row settles a refless branch of a plan only when the host merged it after the commit that brought the plan to the default branch.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #1832
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2

## Changelog

- A merged PR-index row settles a plan's branch that has no remote ref only where the row's `mergedAt` is later than the commit that brought the plan file to the default branch on its first-parent line. A branch name reused by a new plan no longer inherits an older merge in the queue, the plan walk, the merge memo or the merged listing.
- A merged row with no `mergedAt`, or a plan whose landing commit was not read, settles nothing for that plan's refless branches. The branch goes to the host question, and the index still never says `pr: 'none'`.
- The host question for a plan's refless branch reads each merged PR's merge commit and counts only a merge that the plan's landing commit does not contain, so the host no longer answers `merged` from the older PR.
- The plan walk keeps its `headSha` guard for a branch with a remote ref. For a branch with no ref it settled any merged row (`indexSettlesBranch`, `known-pr.ts:189`) and now applies the same date guard.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's plan walk and fleet view read the guarded readings: a slice that a reused name wrongly showed as `merged (PR #<old>)` or `already-merged` shows as unstarted or claimable. -->

## Motivation

Review finding #1550, a member of the umbrella #1832 ("Board reads: PR index, leader stream and brief indicator"), reviewed PR #1548 and found that since #1548 the queue folds every `MERGED`, non-draft index row into its merged set. The index holds the whole history, while the host listing it supplements holds the newest 500 merged PRs on GitHub and 50 on Bitbucket. A slice whose branch name an earlier merged PR used reads as merged, leaves the queue and is never dispatched. #1550 was closed in favour of #1832 with this finding still open.

Verified on `origin/main` at `1016c10f6` on 2026-12-15. The finding holds, and the name reads as merged on six paths, not one:

- **The queue's union has no guard.** `packages/fleet/src/shared/queue-reading.ts:447` builds `merged` from `listing.merged`, `indexMergedHeads(rows)` and the foreign store's keys. `indexMergedHeads` (`packages/domain/src/rules/known-pr.ts:60`) returns the head of every merged, non-draft row and reads neither `mergedAt` nor the plan. `queueOfPlan` receives `new Set([...merged, ...provenFor(plan)])` for every plan (`queue-reading.ts:486-492`).
- **The merged listing carries the same heads.** `mergedBranches` (`packages/fleet/src/server/entry/registryd-main.ts:1384`, `:1417`) unions `indexMergedHeads(store?.rows ?? [])` into `listing.merged` on the store and delta paths, which most ticks with a complete store take.
- **`landedWithoutListing` has its own index arm.** `knownPrFor`/`landedSource` (`queue-reading.ts:779-783`, `known-pr.ts:296`, `:313`) answer `landed` from the old row when the listing is not whole.
- **The merge memo answers from the index with no host call.** `mergeMemoOver` (`registryd-main.ts:726`) answers `merged` from `indexSettledMergedHeads` through `settledMergedHeadsFrom` (`:768-772`, wired at `:3649`), and since #4101 merged on 2026-12-10 it holds a `merged` reading at any age. It answers `queuedHasLanded`, `sliceHasMerged` and the supervisor's `merge`.
- **The plan walk settles a refless branch on any row.** `indexSettlesBranch` returns true when `refTip === null` (`known-pr.ts:187-191`), so the walk reads an unstarted reused slice as `MERGED` (`plan-walk-branches.ts:486`, `:625`, `:642`). `allSlicesConfirmed` and auto-delivery can then deliver the plan, and the delivery chain reaches a reap and `plot-release-refs.sh`.
- **The host question has the same blind spot.** `pr-merged <branch>` answers "has any PR on this head merged" (`skills/plot/scripts/plot-host.sh:71`), so the old PR makes the host answer `merged` too. Sending the branch to the host does not repair the reading.

The merge-subject reading already has a plan-relative guard: `subjectProvenOf` (`registryd-main.ts:924`) proves a branch only where `refs.contains(match.sha, added)` answers `no` (`:961`). Every other reader lacks one.

**The case does not occur on this estate today.** Measured 2026-12-15 against this clone's PR index (1072 merged rows, all with `mergedAt`, oldest 2026-03-15) and 905 plans on `origin/main`: 656 of 1651 slice branches have a merged row, none of those rows predates its plan's adding commit, and no head carries two merged rows. The exposure is latent. It stays worth a fix because one of its paths ends in a delivery and a remote ref deletion, which cannot be undone.

The rule that governs the fix is "A Decision Reads The Index" in CLAUDE.md: the index supplies `pr: 'MERGED'` only as a terminal answer, and a missing answer means *ask the host*. A row from before the plan reached the default branch is an answer about another PR.

## Design

### Approach

- **`[decision-anchor]` The plan begins at its first-parent landing commit.** The bound is the commit that brought the plan file to the default branch on its first-parent line, as `Refs.firstParentAddition` (`packages/domain/src/adapters/refs/refs-git.ts:1206`) answers it, not the `planAdditions` walk (`:1182`), which follows both parents and, for a plan that lands by a merge commit, answers the idea-branch commit. An old PR merged between the idea-branch commit and the plan's merge then reads as older than the plan, which is the safe direction.
- **`[decision-plan-landings]` One walk answers every plan's landing.** A new `Refs.planLandings(ref, dir)` returns each plan file's path to `{sha, at}`, the sha and ISO committer date of its first-parent landing commit, from one `git log --first-parent --diff-merges=first-parent --diff-filter=AR --name-status --format=@%H %cI -- <dir>` walk. `plan-walk-cache.ts:392` caches it by oid beside `planAdditions`, so a tick runs one walk per plan directory. The fixture adapter, `walk-fake.ts:27`, `cachedRefs`, the board's `Refs` composition and every test stub gain the method, and the fixture's `failing` list gains `planLandings`.
- **`[decision-row-guard]` One domain rule decides whether a merged row settles a plan's refless branch.** A new `rules/known-pr.ts` export, `indexMergedHeadsSince(rows, since)`, returns the heads that `indexSettledMergedHeads` settles, keeping only rows whose `mergedAt` parses and is strictly later than `since`. A row with no `mergedAt` or an unparseable one is left out. `indexMergedHeads` stays for the callers that hold no plan.
- **`[decision-unread-asks-host]` An unread landing settles nothing.** A plan with no landing in the walk, a failed `planLandings` read and a row with no `mergedAt` each leave the index's heads out for that plan's refless branches. The index never says `pr: 'none'`, and it never settles on a row it cannot date.
- **`[decision-dated-host]` The host question for a plan's refless branch is dated by identity.** In place of `pr-merged <branch>`, the plan-aware readers ask `Host.prMergeDests(branch)` (`packages/domain/src/adapters/host/host-shell.ts:554-561`), which answers `mergeCommit` and `mergedAt` per merged PR, and count a PR as this plan's merge only where `Refs.containsMany` answers `no` for its `mergeCommit` against the plan's landing sha. A PR with no `mergeCommit` or an `unknown` containment answers `unknown`, never `merged` and never `not-merged`.
- **`[decision-walk-guard]` The plan walk applies the rule to a refless branch.** `readBranchReadings` reads the plan's landing (it already reads the plan's addition at `plan-walk-branches.ts:553`) and settles a refless branch only through `indexMergedHeadsSince`. A branch with a remote ref keeps the `headSha` comparison. This closes the delivery path before any queue change lets a reused slice start.
- **`[decision-memo-guard]` The merge memo asks per plan.** `mergeMemoOver` answers `merged` from the index only for a head that `indexMergedHeadsSince` settles for the plan that names it; the memo's callers that hold a plan pass its landing, and a caller with no plan keeps today's reading. A `merged` reading the memo holds for a branch is held under the plan's landing sha, so a reading taken for an older plan does not answer for a newer one.
- **`[decision-per-plan-set]` `readQueue` builds the merged set per plan.** The index's heads leave the global `merged` set (`queue-reading.ts:447`) and the listing's index-derived heads leave `listing.merged` for the queue's reading (`registryd-main.ts:1384`, `:1417` pass the host's heads and the index rows apart). Each plan's set is the host listing's heads, the foreign keys, its proven heads and `indexMergedHeadsSince(rows, landing(plan).at)`. `landedWithoutListing`, `subjectProofOf` (`:723`) and `claimReadingsOf` (`:622`) take the per-plan set, and `knownPrFor`/`landedSource` read only rows dated after the plan.
- **`[decision-world-method]` The queue world gains one method.** `QueueWorld.planLandings(plans)` answers each plan file's landing or `null` where the read failed, wired in `registryd-main.ts` beside `subjectProven` (`:1477`) through an exported `planLandingsOf(refs, plans)`, so a test passes `refsFixture({ failing: [...] })`. The controller calls the domain and spawns nothing, per the layering rule.
- **`[decision-order]` The destructive readers are guarded first.** Slice 1 guards the walk, the memo and the host question. Slice 2 lets the queue start a reused slice and `waits:` on slice 1, because a reused slice that starts while the memo still answers `merged` gets a desk that the reaper removes once everything is pushed (`reapable.ts:161-167`, `unpushed-after-merge.ts:33-35`).

### Kept behaviour

- A branch with a remote ref settles through the `headSha` comparison, as today.
- `releaseClaim`/`indexPrNumbers`, `loose-delete` and the local-branch sweep read the index only to refuse and delete nothing on a merged row; they keep reading by name.
- `claimReadingsOf` skips merged branches, and its `deadClaims` output is not read (`assign.ts:53-62`); it takes the per-plan set only so that the queue and the claim readings agree.
- The merged listing's host heads still reach every caller of `mergedBranches`; the host's own listing is newest-first and holds a reused name's older PR only within its 500 or 50 rows.

### Open Questions

- [ ] `[question-bitbucket-date]` Bitbucket's `mergedAt` is the first-seen `updated_on` (`packages/fleet/src/shared/pr-refresh.ts:1133-1138`), which can post-date the real merge, so a row for an older PR first seen after the plan landed passes the date guard. Options: store `mergeCommit` in the index row (a `PR_INDEX_VERSION` bump from 10) and test containment as `[decision-dated-host]` does, or accept the exposure on Bitbucket and name it. Recommendation: store `mergeCommit` where the host listing carries it, guard by containment where the row has it and by date otherwise. Not verified: whether the Bitbucket listing carries the merge commit hash. — *Domain; index-contract juror, round 2*
- [ ] `[question-shell-readers]` `plot-reap.sh` and `plot-release-refs.sh` read `pr_merged` per branch with no plan, and `plot-release-refs.sh` deletes a remote ref when any PR for the branch merged and none is open (`:210-232`, `:288-296`). Recommendation: they act on branches of delivered plans, so closing the wrong delivery in slice 1 closes them; slice 1 proves that with a test and adds no plan context to the shell. — *Destructive juror, round 2*
- [ ] `[question-host-cost]` `prMergeDests` costs one host call per refless branch of a live plan that the index does not settle; the memo's 10-minute reuse bounds it. Is the Bitbucket budget enough at the estate's 1651 slice branches, most of which the dated index settles? Measure on the first tick after slice 1. — *Non-functional; round 2 blind spot*
- [ ] `[question-sprint-plans]` The queue reads plans on a `sprint/*` base too (`queue-reading.ts:358`). `planLandings` walks `origin/<default>`, so a plan that exists only on a sprint branch has no landing and settles nothing from the index, and its branches go to the dated host question. Recommendation: accept, and name the case in a test.
- [x] `[question-listing-union]` Closed in round 2: the listing's index-derived heads leave `listing.merged` for the queue (`[decision-per-plan-set]`).
- [x] `[question-listing-union-bypass]` Closed in round 2 by the same decision.
- [x] `[question-memo-bypass]` Closed in round 2: the memo takes the guard in slice 1 (`[decision-memo-guard]`). #4101 merged on 2026-12-10, so no merge order remains.
- [x] `[question-date-precision]` and `[question-date-precision-direction]` Closed in round 2: the first-parent landing replaces the two-parent walk (`[decision-anchor]`); the Bitbucket direction stays open as `[question-bitbucket-date]`.
- [x] `[question-per-plan-callers]` Closed in round 2: `[decision-per-plan-set]` and `### Kept behaviour` list each caller.
- [x] `[question-plan-dates-cost]` Closed in round 2: one cached walk (`[decision-plan-landings]`).
- [x] `[question-edge-case-tests]` Closed in round 2: the slices' test lists carry the cases.
- [x] `[question-docs-scope]` Closed in round 2: see Docs to update.

## Slices

### No refless reader settles a pre-plan merge

- `bug/a-pre-plan-merge-settles-no-refless-branch` — the plan walk, the merge memo and the host question settle a plan's refless branch only from a merge after the plan's first-parent landing; an undated row or plan settles nothing <!-- builds: indexMergedHeadsSince in packages/domain/src/rules/known-pr.ts; Refs.planLandings in packages/domain/src/ports/refs.ts with refs-git.ts, refs-fixture.ts, the plan-walk-cache.ts cache, walk-fake.ts and every Refs stub; the refless arm of readBranchReadings in packages/domain/src/workflows/plan-walk-branches.ts; the plan-keyed memo in mergeMemoOver and settledMergedHeadsFrom in packages/fleet/src/server/entry/registryd-main.ts; the dated host question over Host.prMergeDests and Refs.containsMany --> <!-- tests: tests that fail before the change. packages/domain/test: indexMergedHeadsSince leaves out a row merged before since, a row merged at exactly since, a row with no mergedAt and one with an unparseable mergedAt, a head with an OPEN row and a draft, and keeps a row merged after since (fails before: the export is missing). refs-git-reads.test.ts beside :542: planLandings answers the merge commit for a plan added on a branch commit that reaches main by a merge commit, follows a rename, and answers one walk for many plans (fails before: the method is missing). refs-fixture-reads.test.ts beside :183-219: planLandings answers failed when listed in failing. The plan walk: a plan landed 2026-06-01 naming refless bug/x with a merged row from 2026-01-01 reads bug/x unmerged and the plan not deliverable; a row from 2026-07-01 reads MERGED (fails before: the walk reads MERGED for both). mergeMemoOver with settledMergedHeadsFrom over an injected store with the old bug/x row answers not merged for the newer plan and asks the dated host question (fails before: it answers merged with 0 host calls). The dated host question: a hostFixture whose prMergeDests answers the old PR with a merge commit contained in the plan's landing answers not merged, a newer PR answers merged, and a PR with no mergeCommit answers unknown. A delivered-plan test proves plot-release-refs.sh is never reached for the reused branch --> → TBD

### The queue starts a reused slice

- `bug/an-old-merged-row-does-not-settle-a-reused-branch` — `readQueue` builds each plan's merged set from index rows dated after the plan's landing, and the listing's index heads no longer reach the queue undated <!-- waits: bug/a-pre-plan-merge-settles-no-refless-branch --> <!-- builds: the per-plan merged set in readQueue, landedWithoutListing, subjectProofOf and claimReadingsOf in packages/fleet/src/shared/queue-reading.ts; the dated knownPrFor/landedSource arm; mergedBranches in registryd-main.ts passing the host's heads and the index rows apart; QueueWorld.planLandings wired through an exported planLandingsOf(refs, plans) --> <!-- tests: tests that fail before the change. A readQueue test over queueWorldForRepo with an injected index store holding an old merged bug/x row, a complete-store delta listing and a hostFixture: the slice of a plan landed after the row reads claimable (fails before: expected [] to deeply equal [['bug/x', true, 'not-landed']], measured 2026-12-15). The same wiring with a row merged after the landing reads landed and asks the host nothing. A whole: false listing case for the knownPrFor arm. Two plans naming bug/x, landed before and after the row, beside the-queue-reads-the-merge-subject.test.ts:192-212: only the older plan reads landed. planLandingsOf with refsFixture({ failing: ['planLandings'] }) answers null and the plan's slice goes to the dated host question. A sprint-only plan reads no landing and settles nothing from the index --> → TBD

## Notes

Created on 2026-12-10 from #1550, a member of #1832; `Issue:` names the umbrella, which stays open for its other members. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Round 2 (2026-12-15).** A three-lens panel (index contract, destructive decisions, tests) answered `amend` unanimously; `.plot/panels/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch/r2-panel.md` holds the moderation. The plan grew from one slice to two because the guard on the queue alone leaves the name merged on five other paths, and starting a reused slice before the memo is guarded opens a desk reap.

**`docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md`** (PR #4101) merged on 2026-12-10. Its memo holds a `merged` reading at any age, which `[decision-memo-guard]` keys by the plan's landing.

**Docs to update:** the TSDoc of `indexMergedHeads` (names the callers that hold no plan), `indexSettlesBranch`, `mergeMemoOver`, `readQueue` and `landedWithoutListing` ("A MERGED INDEX ROW ANSWERS FOR NO CALL" becomes "A MERGED INDEX ROW DATED AFTER THE PLAN ANSWERS FOR NO CALL"); the CLAUDE.md sections "A Decision Reads The Index" (the walk, the memo and the queue read a merged row for a refless branch only after the plan's landing) and "One Answer To "Did This Land"" (the plan-aware host question is dated by merge-commit containment), followed by `./scripts/check-agents-md.sh --write`; one changeset per slice naming this plan on its `plan:` line.

**Proposed MoSCoW tier:** Could. The case does not occur on this estate today; the irreversible path keeps it on the list.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 2,
  "questionHistory": [
    {"q": "Does the listing union bypass the per-plan guard?", "a": "answered in round 2", "category": "technical"},
    {"q": "Does the merge memo bypass the per-plan guard?", "a": "answered in round 2", "category": "technical"},
    {"q": "Which direction does the date bound err for a plain merge commit and for Bitbucket?", "a": "answered in round 2", "category": "domain"},
    {"q": "Which callers of the merged set take the per-plan set?", "a": "answered in round 2", "category": "technical"},
    {"q": "Does planAdditionDates share one walk?", "a": "answered in round 2", "category": "nonFunctional"}
  ],
  "deferredItems": [],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": true},
    "domain": true,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": true, "scalability": false},
    "tradeOffs": true
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
