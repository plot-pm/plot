# A tracer plan's phase and deliverable live in the domain

> A tracer plan's phase, its Deliver offer, its `proven` badge and its spike badge are each decided outside the domain or wrongly: `phaseOfPlan` keeps rejected and superseded tracer plans in Design, `board.ts` composes `deliverable` from `proven` in the server, no card renders `proven`, and the spike badge reads only the slice's name; each decision moves into a domain rule with unit tests, and the board renders the answer.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1831
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4164 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/a-tracer-plans-phase-and-deliverable-live-in-the-domain`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- A tracer plan in state `rejected` or `superseded` leaves Design and reads in its state's own phase, as a plan that is not a tracer does.
- `cardControls` answers whether a card offers Deliver, so the board server composes no `deliverable || proven` and a unit test holds the answer.
- A `proven` tracer plan's card shows the word `proven`, derived from the plan's status in the domain.
- A slice row shows the spike badge for a slice that holds a `<!-- spike -->` branch, as well as for a slice named `Tracer` or `Spike`.

<!-- Board impact: the card's phase for a rejected or superseded tracer plan, the Deliver control's source, one new status word on a card and the spike badge's source change. The plan format, the template, the helper scripts and the `docs/plans` layout are unchanged. -->

## Motivation

Issue #1831 tracks open findings from reviews of #1639 and #1645 (`design-work-proves-the-path`, `docs/plans/2026-10-12-design-work-proves-the-path.md`). Its members #1646 (M1-M4) and #1644 (M4) hold four decisions outside the domain, and CLAUDE.md "Every rendered state is a domain property" says each belongs in it. Verified on `origin/main` at `ca979a6b9` on 2026-12-11; all findings still hold and the line numbers below are the current ones:

- **#1646 M1: a rejected or superseded tracer plan reads in Design.** `phaseOfPlan` (`packages/domain/src/rules/workflow-phases.ts:151`) holds a tracer plan in the phase holding `plan:design` in every state but `released`, so `rejected`, `superseded` and unknown states stay in Design. `DESIGN-phases.md` asks only that a tracer never reads in Development or Testing.
- **#1646 M4: the Deliver decision sits in the server.** `board.ts:3330` composes `const deliverable = status === 'deliverable' || status === 'proven'`, `:3486` sets `card.deliverable`, and `:3331` passes `status === 'deliverable'` to `phaseOfPlan` for the Testing bump. `cardControls` (`packages/domain/src/rules/card-controls.ts`) has no deliver field. Only `buildBoard` proves the rule.
- **#1646 M3: no `proven` badge.** `proven` is a status word (`packages/domain/src/rules/phase.ts:85`, `packages/board/src/contract/schema.ts:470`), and the only app reference is the `status-behind` alert text (`card-presentation.ts:629`). No card renders the word.
- **#1644 M4: the spike badge reads the name only.** `isSpikeSlice` (`packages/board/src/contract/schema.ts:1886`) matches the slice name against `tracer` and `spike`. `rows.tsx:1361-1374` decides the badge, the `data-slice-spike` attribute and the amber tone from it. `spikeOf` (`packages/domain/src/rules/spike.ts:37`) already reads the `spike` flag of each branch, and `board.ts` and `card-controls.ts` use it, so a slice that holds the `<!-- spike -->` annotation under another name shows no badge.

Related members of #1831 stay out of this plan: #1646 M2 (Deliver offered on a proven tracer that has dependents) is `[question-dependents]`, and the L-level findings of #1646 and #1644 are not planned here.

## Design

### Approach

- **`[decision-phase-states]` `phaseOfPlan` holds a tracer plan in Design only for the states `draft`, `design`, `approved` and `delivered`.** Every other state, `rejected`, `superseded`, `released` and an unknown word, reads in the phase that holds the state, or `null`. The state list is a named constant in `workflow-phases.ts` with a TSDoc that states what it holds. The existing `released` behaviour is the same rule.
- **`[decision-offers-deliver]` `cardControls` answers `deliver`.** `CardControlsSchema` gains `deliver: z.boolean().default(false)`. It holds where `status` is `deliverable` or `proven`, the two words the server composes today. The Testing bump keeps reading `status === 'deliverable'` alone, so a proven tracer plan offers Deliver and stays in Design. `board.ts` reads `controls.deliver` for `card.deliverable` and builds no boolean of its own.
- **`[decision-proven-word]` The card's status word comes from the domain.** A pure rule in `packages/domain/src/rules/` maps a plan's `status` to its card word and tone for the two words that today have none, and returns `proven` for a proven plan. `card-presentation.ts` renders the answer as a badge with a `data-` attribute so a test asserts the word and not a colour. The badge is a word beside the title and never colour alone.
- **`[decision-spike-slice]` One domain rule answers whether a slice is a spike.** `isSliceSpike` takes the slice's name and its branches, and answers true where `isSpikeSlice`'s name rule holds or any branch carries the `spike` flag. It lives in `packages/domain/src/rules/spike.ts` beside `spikeOf`, as an arrow function. `rows.tsx` calls it where it now calls `isSpikeSlice`. The board's `isSpikeSlice` keeps answering the name rule only if another caller needs it; otherwise it is removed.
- **`[decision-render-only]` The components render an answer and decide nothing.** The browser tests prove that the badges show and the Deliver control appears. The unit tests prove when they hold.

### Open Questions

- [ ] `[question-dependents]` Does Deliver stay offered on a proven tracer plan that has a dependent? #1646 M2 asks to gate the control on "no dependent", or to make the deliver controller refuse a lone delivery. Only `planAutoDeliver` reads dependents today (`dependentsOf`, `packages/domain/src/rules/auto-deliver.ts:313`); the board card knows none. Recommendation: leave M2 to its own plan; this plan moves the existing decision without changing it.
- [ ] `[question-unknown-state]` Does a tracer plan in an unknown state word read in no phase, as a plan that is not a tracer does, or stay in Design? Recommendation: no phase, so the board drops the card the way it drops any other plan whose state no phase holds.
- [ ] `[question-status-words]` Does the card word cover only `proven`, or also `deliverable`, which has a Deliver button and no word? Recommendation: `proven` only; a second word changes cards the issue does not name.

## Slices

### The domain decides the tracer card

- `bug/a-tracer-plans-phase-and-deliverable-live-in-the-domain` — the tracer phase states, `cardControls.deliver`, the status-word rule and the slice-spike rule in the domain, read by `board.ts`, `card-presentation.ts` and `rows.tsx` <!-- builds: the tracer state list in packages/domain/src/rules/workflow-phases.ts, the deliver field in card-controls.ts and its read in board.ts, the status-word rule in packages/domain/src/rules and its render in card-presentation.ts, isSliceSpike in spike.ts and its read in rows.tsx --> <!-- tests: tests that fail before the change. packages/domain/test/workflow-phases.test.ts: a tracer plan in rejected, superseded and an unknown state reads in its state's phase or null, and in draft, design, approved and delivered reads in Design (fails before: rejected reads Design). packages/domain/test/card-controls.test.ts: deliver holds for status deliverable and proven and not for approved, in-progress, delivered and withdrawn (fails before: no field). packages/domain/test/phase.test.ts or a new card-status test: a proven status answers the word proven. packages/domain/test/spike.test.ts: isSliceSpike holds for a slice named Tracer, for a slice named Setup holding a branch with spike true, and not for a slice with neither. packages/board/test: a browser test shows the proven word on a proven tracer card and the spike badge on a slice holding an annotated branch under another name --> → TBD → #4180

## Notes

Created on 2026-12-11 from issue #1831, members #1646 (M1, M3, M4) and #1644 (M4). #1646 M2 is held back as `[question-dependents]`. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the four rules share `workflow-phases.ts`, `card-controls.ts` and the board's card builder, and a split would leave `board.ts` composing half of them.

**Docs to update:** the TSDoc of `phaseOfPlan`, `cardControls` and the new rules; the comments at `board.ts:3307-3331` and `schema.ts:687`, which state the old composition.

**Proposed MoSCoW tier:** Should.
