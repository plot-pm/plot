# Contradiction lens

Position: amend

## 1. What the plan claims that the code or a sibling already does or contradicts

- **The restart action already shows for this desk.** The Changelog and the slice promise "offers the restart action". `restartOffered` (packages/domain/src/rules/restart-offer.ts:1-2,17) accepts `stalled`, `failed`, `ended`, `none`, and `delivery-view.ts:404-408` already enables Restart for a `failed` agent. The reported desk read `worker crashed`, so it was `failed` and Restart was available. The slice adds nothing here, and the Changelog line overclaims. The Design bullet ("the slice checks that the placement does not hide the action") is the true scope: a test that a `stopped` row keeps Restart.
- **The ending record does not reach the row note.** The plan says "the record is available one layer up". `withEndedDesks` (ended-desks.ts:35-58) reads the ending only for registry `AgentEntry` objects and only where `isBrokenState(agent.state)`. It attaches `ended` to the entry, not to the `AgentRow` that the `failed` arm at fleet.ts:5552-5564 words. A row-note function that takes `worker` and `workerExit` has no ending parameter. The plan names no seam for threading `ending` (or a `stoppedNote`) into that arm. Add this to the slice: it is the real work.
- **`endedDeskPlacement` is the wrong home, which answers `[question-which-layer]`.** Its contract is the free-wait and permission-denied cases (ended-desk.ts:99-123). Every other ending returns `waiting-on-you` with `note: ''` (ended-desk.ts:100). Its `quiet` section prints "reaped on the next pass" (ended-desk.ts:119-123), which is false for a stop. `plot-dispatch --stop` keeps the desk and the claim (ending.ts docs for `stopped`; plot-dispatch.sh:1609-1612). A new pure rule beside it (for example `stoppedNote(ending)`), called from the `failed` arm, keeps the "domain property" rule and leaves `endedDeskPlacement`'s `''` contract alone.
- **The plan has no sibling-plan contradiction on the wording itself.** The note says what was observed ("stopped by operator (plot-dispatch --stop)") and gives no instruction, which fits the fleet.ts:5536-5548 rule (notes say what was observed, never what to do). The plan must keep `whereToLook` on the stop note, as the sibling arms do (5562-5563, 5608, 5601).

## 2. Unsaid decisions, with answers from the evidence

- **`[question-quiet-or-waiting]`: keep `waiting-on-you`.** 2026-10-27-no-controller-restarts-a-stopped-slice (Released) decided that the person who stopped a slice decides what happens next (`endingAction` answers `leave`, ending-action.ts:693 area), and that the restart is the next act. `quiet` means "reaped on the next pass" and implies nothing is owed. A stopped desk holds a live claim, so `quiet` hides it. The plan should say that only the note changes, not the group.
- **`[question-other-actors]`: yes, with a guard.** Only `plot-dispatch.sh --stop` writes `stopped`, always with actor `operator` (plot-dispatch.sh:1609; ending.ts actor docs). `plot-fleetctl.sh --stop` goes through the same script (restart plan, Motivation), so a fleet stop also reads "stopped by operator (plot-dispatch --stop)". Word a `stopped` ending from `actor` and `detail`, and fall back to "stopped by <actor>" when `detail` is empty, so a hand-written record cannot print "()". Do not hardcode "operator".
- **A fleet stop and a person's stop read alike.** Sibling slice 2 of 2026-10-27 (fleetctl `--start` restarts the branches its `--stop` listed) treats them differently. The note will not tell the operator which one it is. The plan should state that this distinction is out of scope, or the Notes should say so.
- **`worker` must still be `failed`.** The new note applies only inside the `worker === 'failed'` arm. The plan leaves unsaid what happens when the worker exited 0 (`stalled`/`finished`) or left no exit (`ended`, fleet.ts:5606-5613) while the ending reads `stopped`. State that those arms keep their words, or that a `stopped` ending wins in all of them. Choose one.
- **Race.** plot-dispatch.sh writes the ending after `kill -TERM`; a worker that writes its own ending first, or a `.plot-worker.exit` read before the ending lands, reads as a crash for one scan. State that this transient is accepted.
- The three Open Questions are unchecked boxes in a Draft. The plan cannot go to approval until each has a decision.

## 3. Shippable, and does the Changelog match?

The slice is shippable as one branch. The Changelog does not match what it builds: it promises "offers the restart action" (already true) and omits the new work (threading the ending into the row, a domain `stoppedNote`, and tests). Its "no ending record names a stop" wording is also imprecise: the `failed` arm should keep "crashed" for every ending that is not `stopped`, including `absent` and `unreadable`.

## 4. Must change before approval

1. Name the seam that carries the ending to the `failed` arm (the `AgentRow` and the scan), because `withEndedDesks` does not reach it.
2. Decide the layer: a new domain rule, not `endedDeskPlacement`.
3. Decide quiet-or-waiting: stay in `waiting-on-you`.
4. Decide the actor wording and the empty-`detail` fallback.
5. Rewrite the Changelog: drop "offers the restart action" or turn it into a pinned test.
6. Add `whereToLook` to the stop note, and state the behaviour for `stalled`, `finished` and `ended` rows that carry a `stopped` ending.
