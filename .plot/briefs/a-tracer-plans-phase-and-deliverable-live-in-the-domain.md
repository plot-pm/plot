## Implementation brief — a-tracer-plans-phase-and-deliverable-live-in-the-domain

- **Plan (canonical):** `docs/plans/2026-12-11-a-tracer-plans-phase-and-deliverable-live-in-the-domain.md` on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4164 merged
- **Branch:** `bug/a-tracer-plans-phase-and-deliverable-live-in-the-domain` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is reviewed as code
- **Order:** one slice, no `waits:` line; nothing waits on it. Issue #1831 stays open for `[question-dependents]` (#1646 M2) and the L-level findings.

### What to build

Four decisions about a tracer plan's card sit outside the domain or read wrong. Move each into a domain rule with a unit test, and make the board render the answer.

1. **Phase.** `phaseOfPlan` (`packages/domain/src/rules/workflow-phases.ts:151`) keeps a tracer plan in the phase holding `plan:design` in every state but `released`, so `rejected`, `superseded` and unknown states read in Design. Hold a tracer plan in Design only for `draft`, `design`, `approved` and `delivered`, through a named constant with a TSDoc. Every other state reads in the phase holding it, or `null`.
2. **Deliver.** `board.ts:3330` computes `deliverable = status === 'deliverable' || status === 'proven'` and `:3486` sets `card.deliverable`. Add `deliver: z.boolean().default(false)` to `CardControlsSchema` (`card-controls.ts`), true for `deliverable` and `proven`. `board.ts` reads `controls.deliver` and builds no boolean of its own. The Testing bump at `:3331` keeps `status === 'deliverable'` alone, so a proven tracer plan offers Deliver and stays in Design.
3. **`proven` word.** `proven` is a status word (`rules/phase.ts:85`, `contract/schema.ts:470`) that no card renders. Add a pure rule under `packages/domain/src/rules/` that maps `status` to the card word and tone, returning `proven` for a proven plan and nothing for other words. Render it as a badge with a `data-` attribute (a word, never colour alone). The existing card badges (`roundsBadge`) render in `packages/board/src/app/components/PlanCard.tsx`; `card-presentation.ts:629` is the story `status-behind` alert and is not the render site — the plan's wording names the file loosely, so follow the code.
4. **Spike badge.** `isSpikeSlice` (`contract/schema.ts:1886`) matches the slice name only. Add `isSliceSpike(name, branches)` in `rules/spike.ts` beside `spikeOf`, as an arrow function: true where the name rule holds or any branch has `spike === true`. Call it from `rows.tsx:1361-1374` (the `data-slice-spike` attribute, the amber tone, the `spike` badge). The group's rows already carry a `spike` boolean (`contract/schema.ts:123`). Remove `isSpikeSlice` if no other caller needs it; its tests are in `packages/board/test/unit/branch-facts.test.ts:228`.

### Settled — do not re-derive

- **Do not gate Deliver on dependents.** `[question-dependents]` (#1646 M2) is out of scope; this slice moves the existing decision unchanged. Only `planAutoDeliver` reads dependents today (`auto-deliver.ts:313`) and the card knows none.
- **An unknown state reads in no phase** (`[question-unknown-state]`): the board drops the card as it drops any other plan with a state no phase holds. `DESIGN-phases.md` asks only that a tracer never reads in Development or Testing.
- **Only `proven` gets a word** (`[question-status-words]`). `deliverable` has a button and no word; adding one changes cards the issue does not name.
- **`released` already leaves Design**; the new state list covers it by the same rule, not by a second branch.
- **A component decides nothing** (CLAUDE.md, "Every rendered state is a domain property"). A view state testable only in a browser is a domain property not yet extracted.
- **Style:** arrow functions for every function you write or rewrite. The domain TSDoc states behaviour only; reasoning goes in the commit message. Update the TSDoc of `phaseOfPlan`, `cardControls` and the new rules, and the stale comments at `board.ts:3307-3331` and `schema.ts:687` (`deliverable === (status === 'deliverable' || status === 'proven')`).
- **Absent is not false:** `CardControlsSchema` fields default, so an old payload reads `deliver: false`; keep the `.default(false)` and do not infer it elsewhere.

### Done when

The plan's `## Done when` / slice `tests:` list is the specification. The assertions a naive implementation passes without:

- `workflow-phases.test.ts`: a tracer plan in `rejected`, `superseded` and an unknown state reads in its state's phase or `null`; `draft`, `design`, `approved`, `delivered` read in Design. Fails before: rejected reads Design.
- `card-controls.test.ts`: `deliver` holds for `deliverable` and `proven`, not for `approved`, `in-progress`, `delivered`, `withdrawn`. Catches a rule that offers Deliver too widely.
- A proven-status test (`phase.test.ts` or a new card-status test): `proven` answers the word `proven`, other words answer none.
- `spike.test.ts`: `isSliceSpike` holds for a slice named `Tracer`, for a slice named `Setup` holding a branch with `spike: true`, and not for a slice with neither. The second case is the one the name-only rule fails.
- Browser test in `packages/board/test`: the `proven` word on a proven tracer card, and the spike badge on a slice holding an annotated branch under another name. A proven tracer card still offers Deliver and sits in Design.

Plus: a changeset (`--description first, `bumps:` block last`; package `@plot-pm/board` or `plot`); do not commit generated bundles (`check-no-bundle-diff.sh`). No `.sh` file is expected to change, so `check-shell-lines.sh` should not bite; if one does, pay for any growth in the same change. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/{workflow-phases,card-controls,spike}.ts`, the new status-word rule and its tests, `packages/board/src/server/board.ts`, `packages/board/src/contract/schema.ts`, `packages/board/src/app/components/PlanCard.tsx`, `packages/board/src/app/lib/agent-rows/rows.tsx`, and their tests. At dispatch (`fe366e9`) no open branch with a `tracer`, `card-controls` or `spike` name existed on origin. Slice-spike changes touch `rows.tsx`, a large shared file, so keep the diff to the call sites.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
