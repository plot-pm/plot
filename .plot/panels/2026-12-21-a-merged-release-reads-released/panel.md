# Panel — a-merged-release-reads-released

- **Reconciled:** unanimous amend (estate, testability, user), 2026-12-22
- **Evidence:** all three jurors read the plan and the TypeScript sources; none ran a test.

## Agreed amendments

1. **Wrong citations.** `releaseKnown` does not exist; the function is `releaseRowPr` (`release-row-pr.ts:22`). `APPROVE_NO_DEFAULT_ROW` is at `release-approve-button.ts:52`, not `:49`; the group line is `release-group.ts:221`.
2. **Step 3 needs a code change it does not name.** `releaseTodoEntries` still lists "Approve release" for a released card. `releaseCardApprovable` answers `{disabled, ''}` for a card whose `released` is set, and the test uses a stale `open: true` reading so it fails first.
3. **A released lower version can take the slot.** Exclude released candidates from `ready` and `bound` in `releaseStatusLine`; test released 1.2.0 beside ready 1.3.0.
4. **Kept behaviour and doc comments.** Add `releaseTodoEntries`, `releaseCardApprovable` and `releaseStatusLine`'s selection; update the comments at `release-card.ts:95`, `:167-168` and `release-group.ts:78`.

## Raised by one lens — the finding that decides the plan

- **user:** the fix misses the state the person saw. The W51 sprint closed in `df390c38e` four minutes after release PR #4316 merged, so no Active sprint named 3.2.0 and the row became an **untargeted** card, which hard-codes `released: null` at `release-card.ts:236`. The tag reading covers only versions an Active sprint names. The plan must read `releasedCard(version, tagged)` for an untargeted card, and the caller of `releaseTagsFor` must pass the bound rows' versions. That caller is outside this repository, so it needs its own step and Done-when.

This is not a disagreement: estate and testability tested the targeted path the plan describes and found it sound once amended. Only the user lens replayed the actual incident. Without amendment 5 the plan is correct and fixes nothing the person reported.

5. Read `releasedCard` on the untargeted path, name the out-of-repo version set, and add a test with no Active sprint naming the version.
6. Reword the Board impact comment: a released bound slot shows Book as Released or no action, not the Approve button.
