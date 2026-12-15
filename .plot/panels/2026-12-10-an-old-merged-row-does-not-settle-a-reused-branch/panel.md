# Panel: an-old-merged-row-does-not-settle-a-reused-branch (2026-12-10)

Subject: `docs/plans/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch.md` (Draft, plan PR #4110). Lenses: correctness, operator, factory-fit. Commitment: `Position` in `proceed|amend|reject`.

Reconcile: `divided	amend=correctness,factory-fit	reject=operator`

Every juror committed on its first file; no send-back was needed. The gate takes the positions comma-separated (`proceed,amend,reject`) and answered exit 2 on the `|` form, so all three checks ran with commas.

## Positions and evidence

| Juror | Position | Evidence kind |
|-------|----------|---------------|
| correctness | amend | Read: `git show`/`git grep` on `origin/main`, `gh pr view 4101`, `gh pr diff 4101`. Ran: one read-only `node -e` over this clone's PR index (983 merged rows, all with `mergedAt`). No tests. |
| operator | reject | Read: `git show`/`git grep` on `origin/main` at `f2cf27e5f`, `gh pr view 4101`. No tests, nothing run. |
| factory-fit | amend | Read: `git show`/`git grep`/`git diff`/`git ls-remote`, `gh pr list`, `gh pr diff`. Ran: the same read-only `node -e` index read (983 merged rows). No tests. |

No juror ran a unit test. Every claim about what the planned tests would do in production is a reading of the code, not a test result.

## Shared finding

All three jurors find the same defect in the design: the slice guards only the direct `indexMergedHeads(rows)` term at `queue-reading.ts:400`, and a reused branch name still reads as merged through other paths, so the slice still never starts in production.

1. **Delta listing union** (all three). `mergedBranches` (`registryd-main.ts:1251`) unions `indexMergedHeads(store.rows)` into `listing.merged` on the delta path, which runs on most ticks with a complete store. The plan leaves this as `[question-listing-union]` with "no, in this slice".
2. **Merge memo** (all three). `queuedHasLanded` in production goes through `mergeMemoOver(memoHost, settledMergedHeadsFrom(...))` (`registryd-main.ts:3489-3491`, `:703-737`), which answers `merged` from the same undated index row with no host call. `[decision-unread-asks-host]` assumes the branch reaches the host. PR #4101, which lands first, keeps this behaviour.
3. **The host question** (all three). `pr-merged` answers "has any PR for this branch merged" (`plot-host.sh:71`, `plot-pr-merged.sh:2`), so the old PR also makes the host say merged, and the hand-over check (`:1388`) with it.
4. **`landedWithoutListing`'s own index source** (correctness, factory-fit). `knownPrFor`/`landedSource` (`queue-reading.ts:678-720`, `known-pr.ts:275-296`) answer `landed` from the old row when the listing is not whole.
5. **Tests pass on fakes** (all three). The planned fleet tests fake `QueueWorld.queuedHasLanded` and the listing, so they pass while production still misreads. A fails-first test must run through `queueWorldForRepo` with the real memo wiring and a host fixture.
6. **`[question-date-precision]` states the direction wrongly** (correctness, factory-fit). `git log --diff-filter=AR` on `origin/<default>` returns the idea-branch commit's committer date, not the merge date, and Bitbucket's `mergedAt` comes from `updated_on` (`pr-refresh.ts:1123-1129`), which leans toward settling an old merge.

## Named disagreement

The disagreement is whether the gap above is a patch or a redesign, not whether it exists.

- **correctness and factory-fit (amend):** the rule (`indexMergedHeadsSince`) and the port method (`planAdditionDates`) are sound. The plan must bring the four other readers into scope, possibly as a second slice (correctness amendment 9).
- **operator (reject):** a person running the fleet sees no change after this plan, because each remaining path still answers `merged`, and the plan adds silent failure modes: a failed date read removes the index answer for every branch of that plan with no tick-line word, and a second `git log` walk per plan directory per tick. The operator also finds the Changelog's "the plan walk keeps its own guard" false for this population: `indexSettlesBranch` (`known-pr.ts:187-191`) settles any merged row where `refTip === null`, so the board keeps showing `merged (PR #<old>)` for a claimable slice. Neither other juror examined the board path.

A person decides between growing the plan and rewriting it. Nothing was approved, rejected or moved.

## Shared blind spot check

All three lenses read the code the plan cites and then followed the call chain outward from `readQueue`; that is why they agree on the four bypass paths. What the lenses had in common is that none ran a test, so the claim "the planned test passes while production misreads" is unproven by execution. No juror measured whether a reused branch name occurs in practice: none counted plans on `origin/main` whose slice branch matches an older merged row's head. That count decides the plan's priority and whether the host question needs a dated variant at all. Only factory-fit checked collisions; it named `the-merged-set-reads-the-fresh-store` (approved), which turns the listing into the whole store on most ticks and widens path 1.

## Amendments

1. Bring the delta listing union into scope: keep index heads out of `listing.merged` at `registryd-main.ts:1251`, or carry dated heads through `MergedListing`, and close `[question-listing-union]`.
2. Date-guard the merge memo: `settledMergedHeadsFrom`/`mergeMemoOver` must not answer `merged` for a head whose only merged row predates the plan, or the queue must skip the memo for a branch the date guard refused. State the coordination with PR #4101.
3. Give the host question a date: read `pr-merged-heads` or a merged listing row with `mergedAt` for a reused name, instead of `pr-merged <branch>`.
4. Specify `landedWithoutListing`: a per-plan `merged` set and `answered` map, with `knownPrFor`/`landedSource` reading only rows dated after the plan.
5. Decide whether the board's plan walk applies the same date guard, and correct the Changelog line and the Board impact note about the plan walk's guard.
6. Add a fails-first test through production wiring: `queueWorldForRepo` with `mergeMemoOver(..., settledMergedHeadsFrom(...))`, a store with one old merged `bug/x` row, a complete-store delta listing, and a host fixture whose `prMerged('bug/x')` answers `merged` from the old PR.
7. Correct `[question-date-precision]`: the bound is the idea-branch commit date, and Bitbucket's `mergedAt` is a first-seen `updated_on`; state the direction each error takes.
8. Make an unread date visible: a tick-line word for index rows refused as older than their plan and a distinct word for a failed `planAdditionDates` read.
9. Run `planAdditionDates` in the same `git log` walk as `planAdditions` (`%H %cI`), so a tick runs one walk per plan directory, and list every `Refs` implementer the new method touches (`cachedRefs`, `board.ts`, the test stubs).
10. Add `<!-- waits: bug/fleetd-reuses-a-not-merged-reading -->` and `<!-- waits: bug/the-merged-set-reads-the-fresh-store -->` to the slice line so the fleet holds the stated merge order.
11. Fix the Motivation's "newest 500" to "500 on GitHub, 50 on Bitbucket".
12. If amendments 1 to 6 make one slice too large, split it: the dated rule and the port first, then the readers (listing, walk, memo, host) as a second slice.
