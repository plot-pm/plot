Position: amend

## Findings

1. Most cited facts hold: `release-card.ts:194` discards the tag where a row binds, `:207` reads `released` first, `:109` is `releasedCard`, `:16` is `ReleaseRowReading` with no state, `release-approvable.ts:15` is `open`, and the tests sit at `release-card.test.ts:384` and `release-group.test.ts:261`. Two are wrong: `releaseKnown` exists nowhere in the tree (`git grep` finds only the plan); `release-row-pr.ts:22` is `releaseRowPr`, which pairs a PR with the branch tip. `APPROVE_NO_DEFAULT_ROW` is returned at `release-approve-button.ts:52`, not `:49`.
2. The fix misses the state the person saw for most of the time. `df390c38e` ("plot: record v3.2.0", 18:23:50 +0100) closed the W51 sprint 4 minutes after the merge `82202961c` (18:19:47). The board lists Active sprints only, so after the close no targeted card names 3.2.0, and the still-binding row becomes an `untargeted` card with `released: null` hard-coded (`release-card.ts:236`) and `stateText` `release PR #N open` (`:233`). The changed line 194 reaches only targeted cards, so the cell still shows the approve reason after the close. Also, `releaseTagsFor` reads tags only for "the versions the Active sprints name" (`packages/board/src/server/release-unbooked-reading.ts:165`), so v3.2.0 is not in `tagged` once the sprint closes.
3. Step 3 cannot pass as the slice is scoped ("no new export; the tag reading in releaseCards"). `releaseTodoEntries` emits an entry for every card with a `rowId` (`release-card.ts:304`) and asks `releaseCardApprovable`, which ignores `released` (`:272`). With the stale `open: true` reading of 2026-12-21 and green CI and review, the to-do list shows "Approve release 3.2.0" with `blocks: true`, which blocks delivery. The existing test at `release-card.test.ts:400` uses a card with no row, so it does not cover this.
4. `releaseStatusLine` puts a released candidate into `ready` and `bound` (`release-group.ts:230-234`). Where a stale reading passes `releaseApprovable`, a released lower version takes the slot from a ready higher version and moves the real Approve behind "+1 more ready" (`:242-243`). Kept behaviour does not name the slot order.
5. The user-visible change is larger than the Board impact comment states. For a released slot, `ReleaseGroup.tsx:88-91` renders no Approve button at all, and renders Book as Released where `book` is set. That is a control swap, not a changed "button reason".
6. Step 1's two tests can be asserted as written, and both fail before the change: `:384` expects `released: null`, and `:261` expects `released` null with the button enabled.

## Amendments

1. Approach step 2: also read `releasedCard(version, tagged)` for an `untargeted` card (`release-card.ts:221-237`), and add a test where no Active sprint names the version, a row binds 1.2.0, and tag v1.2.0 exists. The test must read `Released v1.2.0 on <date>` through `releaseGroup` and `releaseStatusLine`.
2. Name the tag reading's version set. `releaseTagsFor`'s caller must pass the bound rows' versions as well as the Active sprints' versions. That caller is outside this repository, so list it as an out-of-repo step with its own done-when.
3. Approach step 3: change `releaseTodoEntries` (and `releaseCardApprovable`) to owe nothing for a card with `released` set. Test it with a bound row and a ready, stale `open: true` reading.
4. Exclude released candidates from `ready` and `bound` in `releaseStatusLine`, or add Kept behaviour and a test for a released 1.2.0 next to a ready 1.3.0.
5. Fix the `releaseKnown` name and the `:49` line reference, and reword the Board impact comment: a released bound slot shows Book as Released or no action, and no Approve button.

## What I looked at

- Plan `docs/plans/2026-12-21-a-merged-release-reads-released.md`, sprint `docs/sprints/2026-W51-one-person-one-agent-path.md`.
- `packages/domain/src/rules/release-card.ts`, `release-group.ts`, `release-approve-button.ts`, `release-approvable.ts`, `release-row-pr.ts`.
- `packages/domain/test/release-card.test.ts:370-402`, `release-group.test.ts:240-266`.
- `packages/board/src/app/components/ReleaseGroup.tsx`, `packages/board/src/app/lib/release-rows-view.ts`, `packages/board/src/server/release-unbooked-reading.ts:150-195`, `packages/domain/src/adapters/refs/refs-git.ts:1285-1300`.
- `git log`/`git show` on `82202961c`, `df390c38e`, `0299284ef`; `git tag --points-at 82202961c`; `git grep` for `releaseKnown`, `releaseTodoEntries`, `releaseTagsFor`, `releaseStatusLine`.
