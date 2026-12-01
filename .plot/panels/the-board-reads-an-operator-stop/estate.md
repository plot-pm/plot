# Estate lens: the-board-reads-an-operator-stop

Position: amend

## 1. What the plan claims that the estate contradicts or already does

- **Restart is already offered; the Changelog claim "offers the restart action" builds nothing.** `restartOffered(worker)` (`packages/domain/src/rules/restart-offer.ts:3,14`) answers true for `failed`, and its callers are `WorkerLogModal.tsx:380` and `delivery-view.ts:407`. It keys on the worker state word and never reads an ending. The desk in the issue reads `failed`, so Restart already shows. Drop the half-sentence from the Changelog, or restate the slice as "a test pins that a `stopped` desk keeps the offer".
- **The stop is already recorded and already worded elsewhere as "leave".** `plot-dispatch.sh:1609` writes `{"reason":"stopped","actor":"operator","detail":"plot-dispatch --stop"}`. `endingAction` answers `leave` for it (`ending-action.ts:164`). `ending.ts` documents `stopped` as "a person's act" (`ending.ts` reason list, `operator` actor entry). The plan's Motivation is correct. The board is the only reader that ignores the record.
- **`stopped` has no wording anywhere on the board.** `grep` finds no `stopped by` string in `packages/` or `skills/`. `endedDeskPlacement` (`ended-desk.ts:95-99`) returns `owed` with `note: ''` for every reason except `permission-denied` and the free-wait pair. So the plan's "wording belongs where the rule already words endings" overstates the estate: only two reasons are worded there.
- **The plan names the wrong consumer for the symptom.** The `worker crashed — exited 143` note is built in the branch-row arm (`fleet.ts:5552-5566`), which takes no ending. The Fleet row reads `agent.ended?.note` first and falls to the branch row's note when it is empty (`working-agents.ts:210-216`). Since the `stopped` placement note is `''` (`ended-desk.ts:95`), the crash note shows through the Fleet row today. Two surfaces print the same word and the plan names one (`fleet.ts`) while its Approach says the fix sits in the other (`ended-desks.ts`).
- **`withEndedDesks` does not reach the branch row.** It runs only on registry entries that `isBrokenState` and hold a desk (`ended-desks.ts:35`), and it is called once, at the payload join (`fleet.ts:9150`). The `failed` arm has no ending in scope. A change in the arm needs a new input (the ending, or the note derived per branch). A change in `endedDeskPlacement` fixes only the Fleet row. The plan must name which surfaces it covers.

## 2. Open questions, answered from the evidence

- **`question-which-layer`:** Put the wording in the domain as a new function beside `endedDeskPlacement`, for example `stoppedNote(ending)`, and have both surfaces call it. Do not change the `note: ''` contract. `fleetRowFacts` already falls back to the row note, so the Fleet row can take it through `agent.ended.note` once `endedDeskPlacement` returns a `stopped` branch. The branch row's `failed` arm takes the same function through the ending that `withEndedDesks` already read. That leaves one wording and two callers. The plan's `<!-- builds: stoppedNote -->` already names this shape.
- **`question-quiet-or-waiting`:** `waiting-on-you` is the default for a recorded stop that the board has no instruction to reap. The supervisor's own rule says "the person who stopped it decides what happens next" (`ending-action.ts` `leave`), and `plot-fleetctl.sh --start` restarts only its own list (`2026-10-27-no-controller-restarts-a-stopped-slice.md`, Slice 2). A person-stopped slice stays parked until a person acts, so moving it to `quiet` would hide a parked claim. Keep `waiting-on-you`, change the word only. Quiet is for desks whose reaper acts (`ended-desk.ts` free-wait case).
- **`question-other-actors`:** The estate writes `stopped` with actor `operator` only (`plot-dispatch.sh:1609`; `ending.ts` states "It writes `stopped` and nothing else"). `plot-fleetctl.sh --stop` goes through the same `--stop`, so a fleet stop also reads `operator` (sibling plan 2026-10-27, Motivation). No other actor exists to word. Print `stopped by <actor>` from the record, and let `detail` render only when non-empty. Do not branch per actor.

## 3. Shippability

- One slice is shippable if it covers both surfaces and the test pins the Fleet row and the branch row. The domain unit test belongs in `packages/domain/test/ended-desk.test.ts` (the file exists). One browser test, `row-placement-quiet-and-ended-desk.browser.test.ts`, already covers ended desks, so the seen-state test has a home.
- The Changelog and the slice line disagree in scope. The slice says "shows the restart action"; the Approach says the slice "checks that the placement does not hide the action". Pick one, per section 1.
- The note carries the literal text `plot-dispatch --stop` from `detail`. A `plot-fleetctl.sh --stop` goes through the same script, so the sentence is right, but the plan should say the text comes from the record and is not hard-coded.

## 4. What must change before approval

1. Delete "and offers the restart action" from the Changelog, or restate it as a test that the offer survives.
2. Name both note-printing surfaces (`fleet.ts` `failed` arm and `fleetRowFacts`) and state that one domain function feeds both.
3. Answer the three Open Questions as above and tick them.
4. State that `endedDeskPlacement`'s `note: ''` contract stays, and that `stopped` stays in `waiting-on-you`.
5. Fix the Notes line: other desks with a `stopped` ending show the same note by construction (empty note falls through), so the count is not needed.
