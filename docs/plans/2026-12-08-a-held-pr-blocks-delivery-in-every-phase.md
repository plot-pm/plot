# A held PR blocks delivery in every phase

> The Delivery tab places every item whose open PR carries a person hold under You › Blocks delivery with the reason `pr-held`, whatever the plan's phase, so a held plan PR of a Draft or Design plan no longer shows as Interrogate under Input to the fleet.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4022
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-held-pr-blocks-delivery-in-every-phase`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- The Delivery tab places a Draft or Design plan whose plan PR carries a person hold under You › Blocks delivery with the reason `pr-held`, not under Input to the fleet as Interrogate.

<!-- Board impact: the Delivery tab moves a held plan PR of a Draft or Design plan from You › Input to the fleet to You › Blocks delivery, and the Blocks delivery count includes it. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `68fb855d8` on 2026-12-08.

- **The phase case returns before the hold is read.** `youCaseOfItem` (`packages/domain/src/rules/delivery-placement.ts:357`) returns `draft-plan` at `:364` for any item in `draft` or `design`. The `held` check at `:374` sits inside the `item.stage === 'pr'` block at `:371`, so a Draft or Design item never reaches it.
- **The reading already carries the hold for a plan PR.** A plan PR row has `wave: ''` (`packages/board/src/server/fleet.ts:8072`), so `rowInSlice` is false and `itemIdOfRow` (`packages/board/src/app/lib/agent-rows/delivery-readings.ts:219`) gives it a branch item of kind `pr`. `rowItem` sets `phase` from the row's `planState` (`:312`), finds the open PR through `hasOpenPr` (`:251`), sets `stage: 'pr'`, and sets `held` where `prHoldViewOf` finds the PR's hold (`:324`). So the item for plan PR #4021 carried `phase: 'draft'` and `held: true` together, and the placement read only the phase.
- **The observed effect.** On 2026-12-08 plan PR #4021 (`idea/handoffs`) carried a person hold (`.plot/state/pr-hold/4021.json`, act `hold`). The board showed `Interrogate · handoffs · #4021 · 4 slices wait` under Input to the fleet and `0 block delivery`. CLAUDE.md states that the Delivery tab places a held PR under You › Blocks delivery with the reason `pr-held`.
- **The existing test covers slice PRs only.** `packages/domain/test/delivery-placement.test.ts:175` asserts `pr-held` for items with `stage: 'pr'` and no `phase`; no case gives a held item a `draft` or `design` phase.

## Design

### Approach

- **`[decision-held-first]` The hold check moves ahead of the phase cases.** `youCaseOfItem` returns `pr-held` where `item.held === true`, after the `unbooked` release case and before the `draft-plan` case. A person's hold is the person's own act on the PR and stops every merge of it (`mergeArm`, `mergeAt`), so it outranks the phase, the owed approvals, the blocked marker and every PR case.
- **`[decision-no-stage-condition]` The check reads `held` alone.** `rowItem` sets `held` only where it found an open PR (`delivery-readings.ts:320-324`), so the check needs no `stage === 'pr'` condition. The `held` check inside the PR block is removed, because the earlier check answers first.
- **No reading change.** The board's mapper already sets `held` on the plan PR item. The fix is in the domain rule only, and the TSDoc of `youCaseOfItem` names the new order.

### Open Questions

- [ ] `[question-draft-flag]` A held Draft plan PR leaves Input to the fleet, so the Interrogate action no longer shows on its row while the hold lasts. This plan accepts that: the hold is the reason the plan cannot move, and the lift returns the row to Input to the fleet. A person may prefer both rows; that is a separate change to the one-placement-per-item rule.

## Slices

### Held check order

- `bug/a-held-pr-blocks-delivery-in-every-phase` — `youCaseOfItem` returns `pr-held` for a held item before the phase cases <!-- builds: youCaseOfItem, the held check ahead of draft-plan --> <!-- tests: tests that fail before the fix. packages/domain/test/delivery-placement.test.ts: an item of kind pr with phase draft, stage pr, a passed PR reading and held true places under you › blocks-delivery with reason pr-held (fails before the fix: input-to-the-fleet, draft-plan); the same with phase design; the same with approvalOwed plan; an item with phase draft and no held still places as draft-plan. packages/board/test/unit/delivery-readings.test.ts: a plan row with wave '', planState draft and an open PR whose number prHolds names maps to a reading with phase draft and held true, and the placement puts it under blocks-delivery (fails before the fix: input-to-the-fleet) --> → TBD → #4026

## Notes

Created on 2026-12-08 from issue #4022. The sprint file is unchanged.

**Docs to update:** the TSDoc of `youCaseOfItem` names the hold check's place in the order. CLAUDE.md already states the intended behaviour and needs no change.

**Proposed MoSCoW tier:** Could.
