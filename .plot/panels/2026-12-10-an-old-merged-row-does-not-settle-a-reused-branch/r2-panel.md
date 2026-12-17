# Panel round 2: an-old-merged-row-does-not-settle-a-reused-branch (2026-12-15)

Subject: `docs/plans/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch.md` (Draft, plan PR #4110), after the challenge round 1 questions landed on the branch. Lenses: index-contract, destructive, tests. Commitment: `Position` in `proceed,amend,reject`. Files carry the `r2-` prefix so round 1's `panel.md` stays intact.

Reconcile: `unanimous	amend	index-contract,destructive,tests`

Every juror committed on its first file (`plot-panel.mjs check` exit 0 for each); no send-back was needed. All three verified on `origin/main` at `1016c10f6`.

## Positions and evidence

| Juror | Position | Evidence kind |
|-------|----------|---------------|
| index-contract | amend | Read: `git show`/`git grep` on `origin/main`, `gh pr view 4101`. No tests run. |
| destructive | amend | Read: `git show`/`git grep` on `origin/main` across the reaper, delivery, claim release, `plot-release-refs.sh` and `loose-delete`. No tests run. |
| tests | amend | Ran: the plan's queue test as a throwaway vitest file (fails on `origin/main`), two probes through `queueWorldForRepo` and `mergeMemoOver` (both still settle `bug/x` from the old row), and a read-only count over this clone's PR index. Scratch files removed. |

Only the tests juror executed code. The delivery-to-reap chain and the desk reap that the destructive juror names are readings, not reproductions.

## Shared findings

1. **The direct guard leaves the name readable as merged elsewhere** (all three). The merged-listing union (`registryd-main.ts:1384`, `:1417`), the merge memo (`:726-772`, wired at `:3649`; since #4101 it holds a `merged` reading at any age), the `knownPrFor`/`landedSource` arm in `landedWithoutListing` (`queue-reading.ts:779-783`), and the host question itself: `pr-merged <branch>` answers "has any PR on this head merged" (`plot-host.sh:71`), so `[decision-unread-asks-host]` returns the same wrong `merged`. The tests juror proved the first two by execution.
2. **The Changelog's "the plan walk keeps its own guard" is false for a refless branch** (index-contract, destructive). `indexSettlesBranch` returns true on any merged row when `refTip === null` (`known-pr.ts:189`).
3. **PR #4101 merged on 2026-12-10**, so the Notes' merge-order coordination is settled, and the memo it changed now holds a `merged` reading at any age (all three).
4. **Line references moved** (all three): `queue-reading.ts:400` → `:447`, `:438-446` → `:486-492`, `:404` → `:451`, `:493` → `:549`; `registryd-main.ts:888` → `:924`, `:1251` → `:1384`/`:1417`, `:737` → `:726`, `:1307` → `:1472`.

## Lens-specific must-fix findings

- **index-contract: the anchor is wrong.** `planAdditions` walks without `--first-parent` (`refs-git.ts:1182`), so for a plan that lands by merge commit it dates the idea-branch commit, and an old PR merged between that commit and the plan's merge passes the guard. `Refs.firstParentAddition` (`refs-git.ts:1206`) already answers the commit that brought the plan to the default branch. On Bitbucket `mergedAt` is the first-seen `updated_on` (`pr-refresh.ts:1133-1138`), so a date guard there can let an old row through; identity (`contains(mergeCommit, addition) === 'no'`, as `subjectProvenOf` does at `registryd-main.ts:961`) is the stronger substitute, and `prMergeDests` already answers `mergeCommit` and `mergedAt` per merged PR (`host-shell.ts:554-561`). Index rows carry no `mergeCommit` today (`PR_INDEX_VERSION` 10).
- **destructive: delivery is exposed today, and the fix opens a desk-reap path.** A refless reused slice reads `MERGED` in the plan walk (`plan-walk-branches.ts:486`, `:625`, `:642`), so `allSlicesConfirmed`/`isDeliverable` can auto-deliver the plan, and the chain reaches a reap and `plot-release-refs.sh --yes`, which deletes a remote ref when any PR for the branch merged and none is open (`:210-232`, `:288-296`). After the queue starts the slice, the memo's undated `merged` answer can reap its desk once everything is pushed (`reapable.ts:161-167`, `unpushed-after-merge.ts:33-35`). The walk and memo guard must land with or before the queue change.
- **tests: the planned tests pass on stubs.** Add a `readQueue` test over `queueWorldForRepo` with an injected index store and host fixture; a `whole: false` case for the `knownPrFor` arm; the two-plan reused-name case beside `the-queue-reads-the-merge-subject.test.ts:192-212`; an exported `planAddedAtOf(refs, plans)` tested with `refsFixture({ failing: [...] })`, because `queueWorldForRepo` builds its own `refsGit` (`:1184-1199`); refs test homes `refs-git-reads.test.ts:542` and `refs-fixture-reads.test.ts:183-219`; `walk-fake.ts:27` gains the new `Refs` method.

## Disagreement on the remedy

The positions agree; the remedies differ in how far the slice grows.

- **index-contract** prefers identity over dates: store `mergeCommit` in the row and test containment against the first-parent addition, or keep dates and accept the Bitbucket exposure by name.
- **destructive** requires the walk and memo guard in this plan, before or with the queue change, because the queue change alone opens a desk reap and leaves the delivery exposure.
- **tests** accepts either covering every reader through production wiring or narrowing the Changelog to the queue's direct index term.

A person chooses between identity and dates; the amendment takes dates against the first-parent addition with identity named as an open question for Bitbucket.

## Shared blind spot check

All three followed the same call chains as round 1 and agree on the same bypass paths, so agreement here is partly inherited. One measurement changes the plan's priority and none of the lenses weighed it: the tests juror counted 656 of 1651 slice branches on `origin/main` with a merged row, and **none** of those rows predates its plan's adding commit, with no head carrying two merged rows. The case does not occur on this estate today within the index's history (from 2026-03-15). That makes the exposure latent, which argues for a smaller tier rather than a smaller fix, because the destructive path is irreversible when it does occur. No juror priced the host question that carries a date (`prMergeDests` per branch) against the Bitbucket budget.

## Amendments

1. Anchor the plan's start on `Refs.firstParentAddition`, read in one first-parent walk per plan directory.
2. Bring every "did this land" reader of a refless branch under the same rule: the plan walk's `indexSettlesBranch`, the merge memo, the merged-listing union and `knownPrFor`/`landedSource`.
3. Date the host question: `prMergeDests` with `mergeCommit` containment against the plan's first-parent addition, in place of `pr-merged <branch>` for a branch the plan names.
4. Order the work so the destructive readers are guarded before the queue starts a reused slice.
5. Correct the Changelog's plan-walk line, refresh every line reference, record #4101 as merged and the 0-of-656 measurement.
6. Replace stub-only tests with production-wiring tests and name the test homes.
