# An old merged row does not settle a reused branch

> A merged PR-index row settles a branch by head name alone, so a slice whose branch name an older, merged PR already used reads as landed: the queue never starts it, and the plan walk can deliver its plan. A merged PR settles a plan's branch only when that PR was cut for this plan: its claim commit's recorded cut base holds the plan, or, for a PR with no recorded cut, it merged after the plan first existed on the plan's base.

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

- A merged PR settles a plan's branch only where the PR was cut for that plan. Where the PR's claim commit records its cut base (`Plot-Base: <base>@<sha>`), the plan's file must exist at that sha. Where no cut is recorded, the PR must have merged after the plan's earliest addition on the plan's base. A branch name reused by a new plan no longer inherits an older merge, and a plan that reaches the default branch through a sprint branch still reads its slices as merged.
- The queue, the plan walk, the merge memo, the delivery check and the host question apply the rule. A merged row that cannot be placed against the plan settles nothing, and the branch goes to the host question; the index still never says `pr: 'none'`.
- A desk's merge question, which holds no plan, reads a PR as this desk's merge only where the PR's head is the desk branch's tip. The reaper and `plot-release-refs.sh` therefore no longer act on an older PR of the same name.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's plan walk and fleet view read the guarded readings: a slice that a reused name wrongly showed as `merged (PR #<old>)` or `already-merged` shows as unstarted or claimable. -->

## Motivation

Review finding #1550, a member of the umbrella #1832 ("Board reads: PR index, leader stream and brief indicator"), reviewed PR #1548 and found that since #1548 the queue folds every `MERGED`, non-draft index row into its merged set. The index holds the whole history, while the host listing it supplements holds the newest 500 merged PRs on GitHub and 50 on Bitbucket. A slice whose branch name an earlier merged PR used reads as merged, leaves the queue and is never dispatched. #1550 was closed in favour of #1832 with this finding still open.

Verified on `origin/main` at `ea047e927` on 2026-12-15. The finding holds, and the name reads as merged on every path that answers "did this branch land":

- **The queue's union has no guard.** `packages/fleet/src/shared/queue-reading.ts:447` builds `merged` from `listing.merged`, `indexMergedHeads(rows)` and the foreign store's keys. `indexMergedHeads` (`packages/domain/src/rules/known-pr.ts:60`) returns the head of every merged, non-draft row and reads neither the PR's cut nor the plan. `queueOfPlan` receives `new Set([...merged, ...provenFor(plan)])` for every plan (`queue-reading.ts:486-492`).
- **The merged listing carries the same heads.** `mergedBranches` (`packages/fleet/src/server/entry/registryd-main.ts:1384`, `:1417`) unions `indexMergedHeads(store?.rows ?? [])` into `listing.merged`.
- **`landedWithoutListing` has its own index arm.** `knownPrFor`/`landedSource` (`queue-reading.ts:779-783`, `known-pr.ts:296`, `:313`) answer `landed` from the old row when the listing is not whole.
- **The merge memo answers from the index with no host call.** `mergeMemoOver` (`registryd-main.ts:726`) answers `merged` from `indexSettledMergedHeads` through `settledMergedHeadsFrom` (`:768-772`, wired at `:3649`), and since #4101 it holds a `merged` reading at any age. Its desk callers pass only a branch: the supervisor's `merge` (`:828`), the queue and idle worlds (`:1216`), the escalation world (`:3710`) and `freshAgentDeskReads` (`:4566`). The reaper reads those answers.
- **The plan walk settles a refless branch on any row.** `indexSettlesBranch` returns true when `refTip === null` (`known-pr.ts:187-191`), so the walk reads an unstarted reused slice as `MERGED` (`plan-walk-branches.ts:486`, `:625`, `:642`), and `allSlicesConfirmed` and auto-delivery can deliver the plan.
- **The delivery check and the host question have the same blind spot.** `deliverability.ts:227` (`packages/board/src/server/controllers/`) asks `Host.prMerged(branch)` per branch, and `pr-merged <branch>` answers "has any PR on this head merged" (`skills/plot/scripts/plot-host.sh:71`). `plot-impl-status.sh:207` reads merged heads by name.
- **`plot-release-refs.sh` deletes a delivered plan's remote refs** where any PR for the branch merged and none is open (`:210-232`, `:288-296`), and keeps a ref that a worktree holds.

The merge-subject reading already has a plan-relative guard: `subjectProvenOf` (`registryd-main.ts:924`) proves a branch only where `refs.contains(match.sha, added)` answers `no` (`:961`).

**A plan's slices merge before the plan reaches the default branch when the plan lives on a sprint branch.** Its slices are cut from and merged into `sprint/<slug>` (`packages/domain/src/rules/slice-base.ts:1-10`), and the sprint branch's merge brings the plan file and every slice merge to the default branch in one first-parent commit. A bound on the plan's landing on the default branch reads every such slice as unmerged, which is why the anchor is the PR's own cut, not the plan's landing.

**The cut is recorded since 2026-12-14.** The loop's claim commit carries `Plot-Base: <base>@<sha>` (`packages/domain/src/workflows/agent-loop.ts:827`), the desk manifest records the same value as `cutFrom` (`:828`, `ports/agents.ts:202-212`), and `Trees.claimBaseTrailer` reads the oldest claim commit's trailer (`ports/trees.ts:574-586`). A claim commit never changes once pushed, so the trailer is a terminal fact about the PR's head.

**The case does not occur on this estate today.** Measured 2026-12-15 against this clone's PR index (1072 merged rows, all with `mergedAt`, oldest 2026-03-15) and 905 plans on `origin/main`: 656 of 1651 slice branches have a merged row, none of those rows predates its plan's earliest addition (`planAdditions`, the two-parent walk), and no head carries two merged rows. The measurement was not repeated against the cut base, because no merged row records one yet. The exposure is latent; one of its paths ends in a delivery and a remote ref deletion, which cannot be undone.

The rule that governs the fix is "A Decision Reads The Index" in CLAUDE.md: the index supplies `pr: 'MERGED'` only as a terminal answer, and a missing answer means *ask the host*. A merged PR cut before the plan existed is an answer about another plan.

## Design

### Approach

- **`[decision-anchor]` A merged PR belongs to a plan when it was cut for that plan.** One domain rule, `mergeBelongsToPlan` in `rules/known-pr.ts`, answers `yes`, `no` or `unknown` from readings as values. With a recorded cut (`Plot-Base: <base>@<sha>`), it answers `yes` where the plan's file, or a file of the same slug, exists at `<sha>`, and `no` where none does. With no recorded cut, it answers `yes` where the PR's `mergedAt` is strictly later than the plan's earliest addition on the plan's base, `no` where it is earlier or equal, and `unknown` where either date is missing or does not parse. A `<base>` with no `@<sha>` counts as no recorded cut.
- **`[decision-cut-field]` The index row records the PR's cut.** `PrIndexRow` gains an optional `cutBase`, the `Plot-Base` value of the PR head's oldest claim commit, and `PR_INDEX_VERSION` moves from 10 to 11. The PR pass writes it once, while the row is `OPEN` and `origin/<head>` exists, through a new `Refs.claimBase(ref)` over `origin/<default>..origin/<head>` (the remote-ref form of `Trees.claimBaseTrailer`), and never rewrites a recorded value. A row with no `cutBase` (every row before the field, a PR first seen merged, a PR opened by hand with no claim commit) uses the date fallback. The field is a bought fact about an immutable commit, not a verdict.
- **`[decision-plan-start]` The fallback bound is the plan's earliest addition on its base.** The bound is the oldest commit, over both parents, that added the plan's file or a file of the same slug on the plan's base (`slice-base.ts`: the default branch, or `sprint/<slug>` for a plan only that branch holds): `planAdditions` (`refs-git.ts:1182`) read on the base, with renames resolved to the oldest addition of the slug. A plan added on a sprint branch and merged to main later keeps its sprint-branch date, so its slices read as merged. The window this leaves is the time a plan PR stays open: an older PR of the same name that merged between the plan's first commit and the plan's merge reads as this plan's. A recorded cut closes that window.
- **`[decision-one-walk]` One cached walk answers every plan's start.** `plan-walk-cache.ts:392` already caches `planAdditions` by oid. A new `Refs.planStarts(ref, dir)` maps each slug to `{sha, at}` of its oldest addition from one `git log --diff-filter=AR --name-status --format=@%H %cI` walk, cached the same way, so a tick runs one walk per base and plan directory. The fixture adapter, `walk-fake.ts:27`, `cachedRefs`, the board's `Refs` composition and every test stub gain the method, and the fixture's `failing` list gains `planStarts`.
- **`[decision-unread-asks-host]` An unread anchor settles nothing from the index.** A plan with no start on its base, a failed walk, and a row that `mergeBelongsToPlan` answers `unknown` for leave that row out. The branch goes to the plan-aware host question. The index never says `pr: 'none'`, and it settles only on a terminal `MERGED` row it can place.
- **`[decision-dated-host]` The host question for a plan's branch applies the same rule.** In place of `pr-merged <branch>`, the plan-aware readers ask `Host.prMergeDests(branch)` (`packages/domain/src/adapters/host/host-shell.ts:554-561`), which answers each merged PR's number, `mergeCommit` and `mergedAt` on both hosts (Bitbucket reads `merge_commit.hash`, `plot-host.sh:1262`, `:4134`), and pass each PR through `mergeBelongsToPlan`, taking its `cutBase` from the index row of the same number where one exists. One `yes` answers `merged`. All `no` answers `not-merged`. Any `unknown` with no `yes` answers `unknown`, which `queuedHasLandedOf` maps to `unaskable` (`registryd-main.ts:1082-1089`): the slice is held, never dispatched again and never delivered on that answer.
- **`[decision-walk-guard]` The plan walk applies the rule to a refless branch.** `readBranchReadings` settles a refless branch from the index only through `mergeBelongsToPlan`; a branch with a remote ref keeps the `headSha` comparison. `allSlicesConfirmed` reads the guarded walk.
- **`[decision-delivery-guard]` The delivery check asks the plan-aware question.** `deliverability.ts:227` asks the dated host question of `[decision-dated-host]` with the plan in hand, and `plot-impl-status.sh` reads the index through `board/plot-pr-index-lookup.mjs` with the plan's slug, so the bundle applies the same rule. Both shell and TypeScript reach the rule through the bundle; no second implementation is written.
- **`[decision-desk-identity]` A desk's merge question is decided by the head, with no plan.** The memo's branch-only callers (supervisor `merge`, escalation, idle pass, `freshAgentDeskReads`) read a PR as the desk's merge only where its head is the branch's tip: a merged index row's `headSha` equal to the remote ref's tip, or, with no remote ref, to the local branch's tip (prefix-matched, as `indexSettlesBranch` does for Bitbucket's 12 characters); and on a miss, `Host.prMergedHeads(branch)` (`ports/host.ts:415`) with the same comparison in place of `pr-merged`. A desk whose tip moved past every merged head reads `not-merged`, which the reaper already treats as keep. A reading held under the same tip is reused; a new tip drops it.
- **`[decision-release-refs]` `plot-release-refs.sh` deletes a ref only where a merged PR's head is its tip.** It reads `prMergedHeads` beside `_plot_merged_lookup` and passes `firstRefRefusal` a new refusal, `tip-not-merged`, where the remote ref's tip equals no merged head. A squash-merged branch's ref still equals its PR's head, so a real merge is released as today; a reused name's new work is kept. This holds even where a wrong delivery happens.
- **`[decision-per-plan-set]` `readQueue` builds the merged set per plan.** The index's heads leave the global `merged` set (`queue-reading.ts:447`), and `mergedBranches` (`registryd-main.ts:1384`, `:1417`) passes the host's heads and the index rows apart. Each plan's set is the host listing's heads that `mergeBelongsToPlan` places, the foreign keys, its proven heads and the index rows it places. `landedWithoutListing`, `subjectProofOf` (`:723`) and `claimReadingsOf` (`:622`) take the per-plan set, and `knownPrFor`/`landedSource` read only placed rows.
- **`[decision-world-method]` The queue world gains one method.** `QueueWorld.planStarts(plans)` answers each plan's start or `null` where the read failed, wired in `registryd-main.ts` beside `subjectProven` (`:1477`) through an exported `planStartsOf(refs, plans)`, so a test passes `refsFixture({ failing: [...] })`. The controller calls the domain and spawns nothing, per the layering rule.
- **`[decision-order]` The destructive readers are guarded first.** Slice 1 adds the rule, the field, the walk, the delivery check, the desk identity and the release-refs refusal. Slice 2 lets the queue start a reused slice and `waits:` on slice 1, because a reused slice that starts while a desk reader still answers `merged` gets a desk that the reaper removes once everything is pushed (`reapable.ts:161-167`, `unpushed-after-merge.ts:33-35`).

### Kept behaviour

- A branch with a remote ref settles through the `headSha` comparison, as today.
- `releaseClaim`/`indexPrNumbers`, `loose-delete` and the local-branch sweep read the index only to refuse and delete nothing on a merged row; they keep reading by name, because a wrong `merged` there refuses a release and cannot delete.
- `claimReadingsOf` skips merged branches, and its `deadClaims` output is not read (`assign.ts:53-62`); it takes the per-plan set only so that the queue and the claim readings agree.
- `plot-reap.sh`'s local-branch kind keeps its containment-plus-own-commit rule and its pinned tip; `[decision-desk-identity]` changes only the worktree kind's merge question.

### Open Questions

- [ ] `[question-bitbucket-date]` Bitbucket's `mergedAt` is the first-seen `updated_on` (`packages/fleet/src/shared/pr-refresh.ts:1133-1138`), which can post-date the real merge, so for a row with no `cutBase` an older PR first seen after the plan started passes the date fallback. The listing carries `merge_commit.hash` (`plot-host.sh:1262`, `:4134`). Recommendation: for a row with no `cutBase` on Bitbucket, answer `no` where the merge commit is contained in the plan's start commit (`Refs.containsMany`), else apply the date. — *Domain; index-contract juror round 2, review F4*
- [ ] `[question-host-cost]` `prMergeDests` and `prMergedHeads` cost one host call per branch the index does not place; the memo's 10-minute reuse bounds it. Measure the Bitbucket spend on the first tick after slice 1. — *Non-functional; round 2 blind spot*
- [ ] `[question-cut-backfill]` Rows merged before the field carry no `cutBase` and keep the date fallback for good. Should the PR pass backfill `cutBase` for a merged row whose head commit is still in the clone (`git cat-file -e <headSha>`)? Recommendation: no; the fallback is safe in the destructive direction because `[decision-desk-identity]` and `[decision-release-refs]` do not use it.
- [x] `[question-sprint-plans]` Closed after the round-2 review (F1, F2): the anchor is the PR's cut or the plan's earliest addition on the plan's base, so a sprint-only plan has an anchor; where neither reads, the host question answers `unknown`, which holds the slice as `unaskable` and never re-dispatches or delivers it.
- [x] `[question-rename]` Closed after the round-2 review: the fallback reads the oldest addition of the plan's slug, so a rename on main does not move the bound; the recorded-cut test matches the file or its slug at the cut sha.
- [x] `[question-listing-union]`, `[question-listing-union-bypass]` Closed in round 2: the listing's index-derived heads leave `listing.merged` for the queue (`[decision-per-plan-set]`).
- [x] `[question-memo-bypass]` Closed after the round-2 review (F3): the desk callers decide by head identity (`[decision-desk-identity]`), and the plan-aware callers by `mergeBelongsToPlan`. #4101 merged on 2026-12-10.
- [x] `[question-date-precision]`, `[question-date-precision-direction]` Closed: a recorded cut replaces dates; the fallback's window is stated in `[decision-plan-start]` and the Bitbucket direction stays open as `[question-bitbucket-date]`.
- [x] `[question-per-plan-callers]` Closed in round 2: `[decision-per-plan-set]` and `### Kept behaviour` list each caller.
- [x] `[question-plan-dates-cost]` Closed: one cached walk per base (`[decision-one-walk]`).
- [x] `[question-edge-case-tests]`, `[question-docs-scope]` Closed: the slices' test lists and Docs to update carry them.

## Slices

### No reader settles another plan's merge

- `bug/a-pre-plan-merge-settles-no-refless-branch` — the plan walk, the delivery check, the desk readers and `plot-release-refs.sh` read a branch as merged only from a PR cut for the plan or, with no plan, a PR whose head is the branch's tip <!-- builds: mergeBelongsToPlan in packages/domain/src/rules/known-pr.ts; PrIndexRow.cutBase in packages/domain/src/entities/pr-index.ts with PR_INDEX_VERSION 11 and the PR pass's write in packages/fleet/src/shared/pr-refresh.ts; Refs.claimBase and Refs.planStarts in packages/domain/src/ports/refs.ts with refs-git.ts, refs-fixture.ts, the plan-walk-cache.ts cache, walk-fake.ts and every Refs stub; the refless arm of readBranchReadings in packages/domain/src/workflows/plan-walk-branches.ts; the plan-aware host question over Host.prMergeDests in deliverability.ts and plot-pr-index-lookup.mjs; the head-identity desk question over Host.prMergedHeads in mergeMemoOver and settledMergedHeadsFrom in packages/fleet/src/server/entry/registryd-main.ts; the tip-not-merged refusal in rules/reapable.ts firstRefRefusal and plot-release-refs.sh --> <!-- tests: tests that fail before the change. packages/domain/test: mergeBelongsToPlan answers yes for a recorded cut whose sha holds the plan file, no for one whose sha lacks it, yes for a sha holding a renamed file of the same slug, and with no cut answers yes for mergedAt after the start, no for one before or equal, unknown for a missing or unparseable date (fails before: the export is missing). refs-git-reads.test.ts beside :542: claimBase reads the oldest claim commit's Plot-Base on a remote ref; planStarts answers a sprint-branch commit for a plan added on sprint/x and merged to main later, and the oldest addition across a rename (fails before: the methods are missing). refs-fixture-reads.test.ts beside :183-219: both answer failed when listed in failing. The plan walk: a plan started 2026-06-01 naming refless bug/x with a merged row cut from a sha that lacks the plan reads bug/x unmerged and the plan not deliverable; a row cut from a sha holding the plan reads MERGED; a sprint plan whose slices merged into sprint/x before sprint/x merged to main reads every slice MERGED (fails before: the first case reads MERGED). deliverability over a hostFixture whose prMergeDests answers the old PR refuses delivery, and answers unknown, not merged, for a PR it cannot place. reapProblems over mergeMemoOver with settledMergedHeadsFrom over an injected store holding the old bug/x row and a desk whose tip is not that row's headSha keeps the desk (fails before: the memo answers merged with 0 host calls and the desk is reapable). plot-release-refs.sh with a remote ref whose tip equals no merged head refuses tip-not-merged and deletes nothing; with a tip equal to the merged PR's head it releases as today. The PR pass writes cutBase once for an OPEN row with a claim commit and never rewrites it --> → TBD

### The queue starts a reused slice

- `bug/an-old-merged-row-does-not-settle-a-reused-branch` — `readQueue` builds each plan's merged set from merges cut for the plan, and the listing's index heads no longer reach the queue unplaced <!-- waits: bug/a-pre-plan-merge-settles-no-refless-branch --> <!-- builds: the per-plan merged set in readQueue, landedWithoutListing, subjectProofOf and claimReadingsOf in packages/fleet/src/shared/queue-reading.ts; the placed knownPrFor/landedSource arm; mergedBranches in registryd-main.ts passing the host's heads and the index rows apart; QueueWorld.planStarts wired through an exported planStartsOf(refs, plans) --> <!-- tests: tests that fail before the change. A readQueue test over queueWorldForRepo with an injected index store holding an old merged bug/x row cut from a sha that lacks the plan, a complete-store delta listing and a hostFixture: the slice reads claimable (fails before: expected [] to deeply equal [['bug/x', true, 'not-landed']], measured 2026-12-15). The same wiring with a row cut from a sha that holds the plan reads landed and asks the host nothing. A whole: false listing case for the knownPrFor arm. Two plans naming bug/x, started before and after the row, beside the-queue-reads-the-merge-subject.test.ts:192-212: only the older plan reads landed. A sprint-only plan whose slice merged into sprint/x reads landed. planStartsOf with refsFixture({ failing: ['planStarts'] }) answers null and the slice is held as unaskable, not queued --> → TBD

## Notes

Created on 2026-12-10 from #1550, a member of #1832; `Issue:` names the umbrella, which stays open for its other members. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Round 2 (2026-12-15).** A three-lens panel (index contract, destructive decisions, tests) answered `amend` unanimously; `.plot/panels/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch/r2-panel.md` holds the moderation. The plan grew from one slice to two because the guard on the queue alone leaves the name merged on five other paths.

**Review of round 2 (head `de8767590`).** F1 (HIGH): the default-branch landing read every slice of a sprint-branch plan as unmerged; the anchor is now the PR's recorded cut, with the plan's earliest addition on its base as the fallback. F2: a sprint-only plan has an anchor, and an unplaceable PR answers `unknown`, which holds the slice. F3: the desk readers decide by head identity, and slice 1 tests the reaper over `mergeMemoOver`. F4: the Bitbucket listing carries the merge commit (`plot-host.sh:1262`). The rename question is answered by reading the slug's oldest addition.

**`docs/plans/2026-12-10-fleetd-reuses-a-not-merged-reading.md`** (PR #4101) merged on 2026-12-10. Its memo holds a `merged` reading at any age; `[decision-desk-identity]` holds it per tip.

**Docs to update:** the TSDoc of `indexMergedHeads` (names the callers that hold no plan), `indexSettlesBranch`, `mergeMemoOver`, `readQueue`, `landedWithoutListing` and `firstRefRefusal`; the `PrIndexRow` schema doc for `cutBase`; the CLAUDE.md sections "A Decision Reads The Index" (a merged row settles a plan's branch only where the PR was cut for the plan; `PR_INDEX_VERSION` is 11) and "One Answer To "Did This Land"" (a desk's and `plot-release-refs.sh`'s merge answer requires the merged head to be the branch's tip), followed by `./scripts/check-agents-md.sh --write`; one changeset per slice naming this plan on its `plan:` line.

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
