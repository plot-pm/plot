## Implementation brief — a-held-pr-blocks-delivery-in-every-phase (slice: Held check order)

- **Plan (canonical):** `docs/plans/2026-12-08-a-held-pr-blocks-delivery-in-every-phase.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Branch:** `bug/a-held-pr-blocks-delivery-in-every-phase` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the `plot/review` channel, as for every slice of this repository

This is the plan's only slice. Nothing waits on it and it waits on nothing.

### What to build

Plan PR #4021 (`idea/handoffs`) carried a person hold (`.plot/state/pr-hold/4021.json`, act `hold`) on 2026-12-08. The board showed `Interrogate · handoffs · #4021 · 4 slices wait` under Input to the fleet and `0 block delivery`. CLAUDE.md says the Delivery tab places a held PR under You › Blocks delivery with the reason `pr-held`. The reading was right and the rule was wrong: the item for #4021 carried `phase: 'draft'` and `held: true` together, and `youCaseOfItem` (`packages/domain/src/rules/delivery-placement.ts`) returns `draft-plan` for any `draft` or `design` item before it reaches the `held` check, which sits inside the `item.stage === 'pr'` block.

The change is in that one function. Move `if (item.held === true) return YOU_CASES['pr-held'];` out of the `stage === 'pr'` block to the line after the `unbooked` release case and before the `draft-plan` case. Delete the old line inside the block. Update the TSDoc of `youCaseOfItem` to name the hold check's place in the order. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The hold outranks the phase, the owed approvals, the blocked marker and every PR case.** A person's hold stops every merge of the PR (`mergeArm`, `mergeAt`), so no other case is more urgent for that item. Do not place it after `draft-plan` and special-case a held draft: that is the shape that failed.

**The check reads `held` alone, with no `stage === 'pr'` condition.** `rowItem` (`packages/board/src/app/lib/agent-rows/delivery-readings.ts:320-324`) sets `held` only where it found an open PR, so `held` already implies a PR. Adding `stage === 'pr'` would not change an answer today and would invite the next reader to think a held item can lack a PR. Do not add it.

**No reading change.** A plan PR row has `wave: ''` (`packages/board/src/server/fleet.ts:8072`), so `itemIdOfRow` gives it a branch item of kind `pr`, `rowItem` sets `phase` from `planState`, and `prHoldViewOf` sets `held`. The board's mapper is correct. Do not touch `delivery-readings.ts` outside its test.

**The held Draft PR leaves Input to the fleet while the hold lasts.** The Interrogate action no longer shows on its row. The plan accepts this (`[question-draft-flag]`): the hold is why the plan cannot move, and a lift returns the row. Showing both rows breaks the one-placement-per-item rule and is a separate change. Do not build it here, and do not resolve the open question in the plan.

**Rules carried over.** Absent is not false: an item with no `held` field places as before, so `held === true` stays strict equality. Write no `function` declaration; any helper you add is an arrow (CLAUDE.md). The shared placement rule feeds the Mine mode and the section counts, so read the surrounding tests for a count that moves with the placement.

### Done when

The plan's `## Slices` entry is the specification. Put the new tests in `packages/domain/test/delivery-placement.test.ts` and `packages/board/test/unit/delivery-readings.test.ts`. Each must fail before the fix:

- **An item of kind `pr` with `phase: 'draft'`, `stage: 'pr'`, a passed PR reading and `held: true`** places under `you` › `blocks-delivery` with reason `pr-held`. Before the fix it reads `draft-plan` under Input to the fleet.
- **The same with `phase: 'design'`.** A fix that special-cases `draft` passes the first case and fails this one.
- **The same with `approvalOwed: 'plan'`.** This catches a hold placed after the approval cases.
- **An item with `phase: 'draft'` and no `held`** still places as `draft-plan`. This catches a hold check that fires for every draft.
- **`delivery-readings.test.ts`:** a plan row with `wave: ''`, `planState` draft and an open PR whose number `prHolds` names maps to a reading with `phase: 'draft'` and `held: true`, and the placement puts it under blocks-delivery. This proves the reading and the rule agree end to end; the domain tests alone pass with a mapper that never sets `held`.

Plus: add a changeset for `plot` (patch). Its first line is the plan's Changelog sentence, its comment block carries `plan: docs/plans/2026-12-08-a-held-pr-blocks-delivery-in-every-phase.md`, and the `bumps:` block comes last. The `plan:` line never comes first (`scripts/check-changeset-packages.sh` refuses it).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it. Do not commit a rebuilt `board-server.mjs`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. The plan's slice line currently ends `→ TBD`; the opener replaces it.

### Scope guard

This branch owns `packages/domain/src/rules/delivery-placement.ts`, `packages/domain/test/delivery-placement.test.ts`, `packages/board/test/unit/delivery-readings.test.ts` and one changeset under `.changeset/`. CLAUDE.md already states the intended behaviour and needs no change. The sibling held-PR slices (`a-held-pr-refuses-every-merge`, `the-gate-refuses-a-shell-merge-of-a-held-pr`, `the-loop-does-not-mark-a-held-pr-ready`) have briefs on `main` and touch merge paths, the gate and the loop, not placement.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
