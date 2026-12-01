# Cost lens: the-board-reads-an-operator-stop

Position: amend

## Findings

1. The plan prices one surface and the code has two. The `failed` arm (`packages/board/src/server/fleet.ts:5552-5562`) words a BRANCH row (`AgentRow.note`) and never reads an ending: `grep ending` finds no ending read in fleet.ts near it. `withEndedDesks` (`ended-desks.ts:29-52`) words a REGISTRY entry (`AgentEntry.ended`), and only for entries where `isBrokenState(agent.state)` (`ended-desks.ts:37`, `schema.ts:4011`). The plan's Approach says the record "is available one layer up" (line 29); it is not available inside the `failed` arm. Reaching it means passing the desk reading into the row classifier, a new input on a function with about 6 000 lines of context. That cost is not named.

2. The wording may already be reachable without the fleet.ts change. `fleetRowFacts` (`working-agents.ts:210-216`) prefers `agent.ended.note` over the row's note. A `stopped` ending today gives `endedDeskPlacement` a `note` of `''` (`ended-desk.ts:99`, owed branch), so the falsy note falls through to the row's `worker crashed` text. Filling the domain note alone fixes the Fleet row at the cost of one branch in one rule. The plan must say whether the Delivery/branch-row note (fleet.ts) is also in scope, because that is the expensive half.

3. Contract cost of the domain option (Open Question 1). `EndedDeskPlacement.note` is documented `''` when "a person must look and there is no ending to word" (`ended-desk.ts:42`). A `stopped` ending is an ending, so a non-empty note is consistent with the doc comment; the contract does not change. Callers: `ended-desks.ts:42` only in src, plus `schema.ts:4191` (type), `working-agents.ts:100,125,210`, and tests `packages/domain/test/ended-desk.test.ts` (13 cases) and `packages/board/test/unit/ended-desks.test.ts`, plus `row-placement-quiet-and-ended-desk.browser.test.ts`. Blast radius is small: add 2-4 domain cases and one board unit case. The plan names none of these files.

4. The restart bullet is already built. `restartOffered` (`restart-offer.ts`) returns true for `failed`, `stalled`, `ended`, `none`; the slice line "shows the restart action" asks for what a `failed` row already gets (`delivery-view.ts:66`). Remove it from the slice, or reduce it to one test that the stop wording does not hide the action. As written, the Changelog promises "offers the restart action" as new behaviour; it is not.

5. Open Question 2 (section). A stop keeps the desk and claim and "the person who stopped it decides" (`ending.ts:119-122`). The supervisor leaves it alone, so it is not reaped. Proposed answer: keep `waiting-on-you` (`owesPerson: true`) with the stop wording. `quiet` means "reaped on the next pass" (`ended-desk.ts:116`), which is false for a stopped desk. Moving it to quiet would also need the `working-agents.ts:125` filter to stay consistent. Cost of waiting-on-you: zero new placement code.

6. Open Question 3 (actors). `stopped` has exactly one writer and one actor, `operator` (`ending.ts:119,186`). Proposed answer: word it `stopped by <actor>` from the record and add no actor branch; an unknown actor prints as written. A `detail` of `''` must print `stopped by operator`, not `stopped by operator ()`. The plan's format string `stopped by <actor> (<detail>)` does not say this.

7. Honest scope of the Changelog. It states the literal `stopped by operator (plot-dispatch --stop)`, which only the registry surface can produce unless finding 1 is done. Say which surface.

8. CI and attention cost is low: one slice, one branch, `packages/domain/**` and `packages/board/**` related tests and typecheck, no e2e, no bundle diff. Sibling `2026-11-27-a-desk-reads-quiet-from-its-live-signals` (Released) touched the same quiet reading; no live conflict. The one risk is the 6k-line fleet.ts edit if finding 1's heavy half is chosen.

## Required before approval
- Pick the surface: Fleet registry row only (recommended, cheap) or also the fleet.ts branch row (adds an input to the classifier).
- Delete or narrow the restart claim in the slice and Changelog.
- Answer the three questions as proposed above (domain wording; stays waiting-on-you; actor printed as recorded, empty detail omits parentheses).
- Name the tests touched: `ended-desk.test.ts`, `ended-desks.test.ts`.
