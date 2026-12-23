# Operator juror, round 2

Position: amend

Lens: what a person running the fleet and the board sees on a plan card before and after the change; the chip's word, accessible name and tooltip; whether a failure reads as a fact about the plans; rollback; fit at 375 px.

Subject: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md` at `6e3fda68b`, compared with `origin/main` at `4f27712ec`.

## (a) Defect statement

True on `origin/main` at `4f27712ec`. Every citation I re-read holds: `plan-card-facts.ts:364-371` (the Assignee, else the newest `Started:`, else nobody) and `:263` (`shape.reading.author`, the Shape letter); `card-facts.ts:321-324` (two sources); `card-presentation.ts:579-593` (`presentAssignees`, ternary chain with a bare-label fallback); `Card.tsx:425` (the `word` slot); `board.ts:1425-1426`, `:2665`, `:2770-2771`, `:2971-2973`, `:3358-3359`; `plan-facts.ts:105`; `ports/refs.ts:781`; `story-card-facts.ts:171`; `ticket-card-facts.ts:133`; `delivery-view.ts:1232`; `delivery-row-facts.ts:68-75`; `mine-filter.ts:145-148`; `ownership.ts:344`; `plan-owner.test.ts:24`; `docs/domain/card-grammar.md:43`. `board-inputs.ts:57` is cited without its directory; the file is `packages/domain/src/workflows/board-inputs.ts`, and line 57 is the `plans.authors` refusal as stated. No citation is false.

## (b) Approach, from the operator's seat

What the operator sees after the change, on a Draft, Design, Approved or Delivered card with no `Assignee:` and no `Started:` and a declared author: a filled `JW` avatar with the muted word `author` beside it, accessible name `Authored by @jwloka`, tooltip `Authored by @jwloka`. Today the same card shows a dashed circle with `unassigned`. The word is `aria-hidden` (`Card.tsx:425`), so a screen reader hears the label alone, which carries the same information. The wording sits well beside the existing `Assigned: @a` and `Started by @a on <date>`. A terminal card is unchanged. A failed default-branch author read shows `Assignee unknown` on the board's own build. These decisions answer my round-1 points 1 to 3.

Width at 375 px: the footer reserves the assignee group's width in an invisible mirror (`Card.tsx:586-593`) that renders the same `word`, and the visible group (`Card.tsx:646-648`) draws over it. The avatar is `size-6` filled or dashed alike, and `author` (6 characters) replaces `unassigned` (10), so the reserved space shrinks. A card that shows a written assignee today keeps `word: null` and is unchanged. Nothing new can cross the card edge.

Rollback: true as stated. The `CardFactsSchema` literal lives only in `packages/board/src/contract/schema.ts` and `entities/card-facts.ts`, served by the board to its own client from one build; no snapshot or index carries it, so a revert of the slice restores today's chip with no protocol step.

**One failure still reads as a fact, and the plan says it does not.** `[decision-failed-read]` states: "The served path needs no change: `board-inputs.ts:57` refuses the whole build where the snapshot's `authors` answer is unread." That refusal covers only `plans.value.authors`, the default-branch walk. A branch-only plan's author on the served path comes from fleetd's `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts:112-120`), which writes `author: ''` where `refs.branchPlanAuthors` fails, and `snapshot.ts:175` documents `''` or absent as "no author was read" with no failed marker. `board.ts:2971-2973` then copies only a truthy author. So while fleetd runs, which is when the board takes the served path, a failed branch author read gives `{ value: '' }` and the card reads `Unassigned`: a statement about the plan whose true cause is a git read that failed. All four motivating plans are branch-only, so this is the path they take on an operator's board with the fleet up. Today the failure shows nowhere; after the change it shows as `Unassigned`, which is the exact shape round-1 amendment 2 asked the plan to prevent.

Two smaller observations, neither blocking on its own:

- `PresentedAssignees.word`'s TSDoc (`card-presentation.ts:144`) reads "A muted word beside the empty circle (`unassigned`)", and `AssigneesView`'s TSDoc (`Card.tsx:400-404`) describes only the empty circle. After the change the word stands beside a filled avatar too. "Docs to update" names neither.
- The same Draft card can carry a Shape reason that reads `author A, juror O` (`card-presentation.ts:371`), where `author` means the Shape letter, beside the footer word `author`, where it means the git author. The tooltip and accessible name disambiguate the footer; I note it as a possible misread, not a defect.

## (c) Slices and tests

One slice, buildable in one PR. The split into fail-before and regression guards is now correct by reading: the declared-author fallback, the unknown case, `declaredPerson`, the `authored` presentation through `presentCard` and both board-build cases fail before; the undeclared, empty, Assignee-wins, Started-wins, terminal and `planOwner` cases pass before (the terminal cases pass before only because vitest does not typecheck the extra `gitAuthor` field, which is acceptable). The existing browser test `plan-card-grammar.browser.test.ts:154-157` (`#plan-cold` reads `Unassigned` and `unassigned`) builds a catalogue card with no author and no directory, so it stays green; it is a guard the plan could name. Missing from this lens: a board-build test where `branchPlanAuthors` fails (`refsFixture`'s `failing` list already accepts `'branchPlanAuthors'`, `refs-fixture.ts:181`) — the builds comment names `board.ts:1425-1426` but no test reaches that arm; and nothing tests the served-path case above, because the plan believes it needs none.

## (d) Round-1 amendments

1. Applied. Every Open Question is checked and points at a decision; `[question-mine-filter]` records no change with the right citations.
2. Applied incompletely. The board's own build is covered, but the served-path claim is false for branch-only plans (see (b)), and no test covers a failed `branchPlanAuthors`.
3. Applied. `declaredPerson` replaces only the approver-and-author step; the Assignee keeps `handle()`; `ownerOf` is out with a reason.
4. Applied. `gitAuthor`, with the collision named.
5. Applied. The split is correct; the approver-alone case is gone. The "`planFactsOf` carries the author" item is covered by the two board-build tests rather than its own line, which suffices.
6. Applied. The Notes give the true reason and name the `presentCard` test as the only guard.
7. Applied. `card-grammar.md:43` is in the list, both citations are fixed, Motivation names the branch-only path.
8. Applied. `[decision-revert]` states it.

## (e) Amendments still needed

1. Correct `[decision-failed-read]` for the served path. Either carry a failed marker for a branch-only author in the snapshot (for example an `authorRead: 'failed'` field on the `BranchPlansValueSchema` entry, which raises `SNAPSHOT_PROTOCOL` the way #3992 did, with the same fall-back to the board's own reads on a build mismatch) and map it to `{ unknown: 'failed' }`, or state in the decision and the Changelog that on the served path a failed branch author read still shows `Unassigned`, and drop the sentence "The served path needs no change".
2. Add a fail-before board-build test where `branchPlanAuthors` fails for a branch-only fallback card, expecting `Assignee unknown`.
3. Add the TSDoc of `PresentedAssignees.word` and of `AssigneesView` to "Docs to update".

## What I read and ran

I ran no tests, no board and no `gh`. Every finding comes from reading code at `origin/main` and the plan at `6e3fda68b`.

Read: the plan; `.plot/panels/2026-12-10-a-plan-card-names-its-declared-author/panel.md` and `operator.md`; on `origin/main`: `packages/domain/src/rules/plan-card-facts.ts:255-270, 330-380`; `packages/domain/src/entities/card-facts.ts:310-330`; `packages/board/src/app/lib/card-presentation.ts:130-150, 570-600`; `packages/board/src/app/components/Card.tsx:395-435, 530-600, 635-660`; `packages/board/src/server/plan-facts.ts:85-130`; `packages/board/src/server/board.ts:1418-1430, 2660-2668, 2764-2778, 2966-2976, 3354-3362`; `packages/domain/src/workflows/board-inputs.ts:45-65`; `packages/domain/src/workflows/board-card-reads.ts:70-130`; `packages/domain/src/entities/snapshot.ts:168-190`; `packages/board/src/app/lib/agent-rows/delivery-row-facts.ts:60-76`; `mine-filter.ts:143-149`; `packages/domain/src/rules/ownership.ts:342-346`; `packages/domain/src/ports/refs.ts:779-783`; `delivery-view.ts:1230-1234`; `packages/domain/test/plan-owner.test.ts:20-28`; `packages/board/test/unit/plan-and-story-cards-carry-owner.test.ts`; `packages/board/test/integration/plan-card-grammar.browser.test.ts` (fixture lines); `docs/domain/card-grammar.md:40-46`.

Commands: `git fetch -q origin`; `git log -1`; `git rev-parse --short origin/main`; `git show origin/main:<path> | sed -n ...` for each file above; `git grep` on `origin/main` for `PresentedAssignees`, `assignedFrom`, `ownership.assignees`, `data-assignees`, `data-assignee-word`, `Unassigned`, `author` in `card-presentation.ts`, `branchPlanAuthors`, `branchPlanSet`, `board-inputs`, `CardFactsSchema`, and `author` in `packages/board/test/catalogue/`.
