Position: amend

## Findings

1. Most cited facts hold on 9b459bf60: `release-card.ts:16` `ReleaseRowReading` (no state field), `:109` `releasedCard`, `:194` `const released = row === undefined ? releasedCard(...) : null`, `:207` `stateText` reads `released` first; `release-approvable.ts:15` `open`; `release-row-pr.ts:22` `releaseRowPr`; `release-group.ts:78` the candidate's `released` doc; `release-card.test.ts:384` and `release-group.test.ts:261` are the two tests named. `v3.2.0` points at `82202961c` (`git tag --points-at`). Two line numbers are off: `releaseStatusLine` is at `release-group.ts:221`, not 222; `APPROVE_NO_DEFAULT_ROW` is returned at `release-approve-button.ts:52`, not 49 (49 is the `releaseApprovable` call).
2. The approach fixes the slot that the Motivation describes. `releaseStatusLine` (`release-group.ts:57-59`, `:65-67`) already disables the button with no reason and no caption, and prints `Released <tag> on <date>`, for any slot whose `released` is set. `releaseGroup` already copies `c.released` into each candidate (`release-group.ts:158`). The plan reuses `releasedCard` and builds nothing new.
3. Step 3 contradicts the code it keeps. `releaseTodoEntries` (`release-card.ts:303-306`) owes an entry for every card with `rowId !== null` and never reads `released`. `releaseCardApprovable` (`:271-272`) answers `releaseApprovable(pr, held)` for a bound card. With `rowId` kept, a tagged bound card therefore owes a to-do line. Where the PR reading still reads `open: true` (the stale cache of 2026-12-21), that line is `blocks: true` and carries the `blocks-delivery` marker (`todo-list.ts:135`). The test step 3 asks for ("owes no approval") fails unless these two functions change, and the plan names neither function as changing. Today's test at `release-card.test.ts:400` passes only because `rowId` is `null`.
4. Step 1 says the card-level test "now expects ... the button disabled". The card test at `:384` asserts the button through `releaseCardApprovable`, which (finding 3) stays `enabled` for a bound row. That expectation also needs the change from finding 3.
5. `releaseStatusLine`'s `ready` filter (`release-group.ts:51-53`) reads only `rowId`, `pr` and `releaseApprovable`, not `released`. With the stale `open: true` reading, a released candidate counts as ready. With two candidates (released 1.2.0, open 1.3.0 ready), the slot takes 1.2.0 as the lowest version, shows no Approve, and moves the real ready PR to `+1 more ready` (`:63-64`). The Kept behaviour list does not name this caller.
6. Doc comments state the old order and change meaning: `ReleaseCardView.released` (`release-card.ts:95`, "where no row binds"), the `releaseCards` `@param tagged` (`:167-168`, "a bound row wins"), and `ReleaseCandidate.released` (`release-group.ts:78`). The plan does not name them.
7. The only `packages/*/src` caller outside the domain is `ReleaseGroup.tsx:66-93`, which reads `line.released` first and so needs no change. `releaseCards` and `releaseTodoEntries` have no caller in this repository (`git grep`), so their callers are in the extension that renders the Delivery tab. The plan states this for the row source only, not for these two functions.
8. The plan has no Done-when section. The tests in steps 1 and 3 fail before the change, but step 3 also fails after the change as written (finding 3).

## Amendments

1. Step 3: name the change: `releaseTodoEntries` skips a card whose `released` is set, and `releaseCardApprovable` answers `disabled` with reason `''` for such a card. Add the test case with a stale `open: true`, CI-green reading, so that the test fails on the current code.
2. Step 2 or a new step: exclude a candidate whose `released` is set from `ready` in `releaseStatusLine`. Add a two-candidate test (released 1.2.0 with stale open reading, ready 1.3.0) that expects the slot to hold 1.3.0.
3. Kept behaviour: add `releaseTodoEntries`, `releaseCardApprovable`, the `ready`/`others` selection of `releaseStatusLine`, and `ReleaseGroup.tsx` (unchanged, reads `line.released` first).
4. Change the doc comments at `release-card.ts:95`, `:167-168` and `release-group.ts:78` to the new order.
5. Correct the line references: `release-group.ts:221`, `release-approve-button.ts:52`.

## What I looked at

- Read: the plan; `packages/domain/src/rules/release-card.ts`, `release-group.ts`, `release-approve-button.ts`, `release-approvable.ts`, `release-row-pr.ts`, `todo-list.ts`; `packages/domain/test/release-card.test.ts:370-403`, `release-group.test.ts:245-265`; `packages/board/src/app/components/ReleaseGroup.tsx:60-100`.
- Ran: `git grep` for the four release functions; `git tag --points-at 82202961c`; `git log -1 0299284ef`.
