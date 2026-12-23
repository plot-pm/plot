## Implementation brief — a-person-amends-a-slice-in-review (slice: Board amend)

- **Plan (canonical):** docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3979 merged
- **Branch:** `bug/the-board-amends-a-slice-in-review` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, `plot/review` status on the PR head)

This is the fifth and last slice in heading order. Every slice above it has merged: #3982 (edit-hold store, `editHold`, `plot-ask.mjs edit-hold`/`edit-hold-lift`), #3990, #3997 and #4001 (`amendSlice`, `plot-amend-command.mjs`). Nothing waits on this slice except the plan's delivery.

### What to build

On 2026-12-07 at about 15:34 fleetd read a person's hand edit as a dead run's leftovers and started an agent over it on two desks; PRs #3971 and #3974 were closed. The four merged slices hold the rules and the two shell-side entry points. A person who has a board open still has no button for either. This slice puts the board in front of them, and adds nothing to the decisions. Build, in order:

1. **`amendAction(facts)` and `editHoldAction(facts)`** in `packages/domain/src/rules/`, pure, values only. Each answers `{enabled, reason}` for every agent, in the shape of `prHoldAction` (`rules/pr-hold-person.ts`). `amendAction` reasons, in this order: `board runs unattended`, `sending`, `no PR`, `PR merged`, `PR closed`, `question waiting — use Continue`, `fixer running on #<pr>`, `worker running`. They are the plan's words; keep them, and keep the order the same as `amendTarget`'s so the button never says yes where the controller says no. `editHoldAction` answers the control (`hold` or `lift`) from the person record and the amendment record (`EditHold` in `rules/edit-hold.ts`), and disables with `board runs unattended` or `sending`. Reuse `amendTarget`'s readings where they fit; do not copy its chain.
2. **`POST /api/amend {"branch","instruction"}`** in `packages/board/src/server/amend.ts`, beside `restart.ts`, which is the template (same-origin check, `readJsonBody(req, BODY_LIMIT)`, pulse readers, `callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' })`). It calls `amendSlice` (`packages/fleet/src/shared/amend-command.ts`). Status: 200 with the started `pid` (plan's wording; `restart` answers 202, so state the choice in the PR), 403 `unattended`, 400 for a missing or non-string `branch` or `instruction` or one over `ANSWER_MAX`, 409 for every refusal with its `reason` and `detail`. Register it in `packages/board/src/server/index.ts` beside `/api/restart`.
3. **`POST /api/edit-hold {"branch","reason"}` and `POST /api/edit-hold-lift {"branch"}`** in `packages/board/src/server/edit-hold-route.ts`, modelled on `pr-hold-route.ts` (`routeFor`, `prHoldStatus`). The workflow is `editHoldAt`/`editHoldLiftAt` through `editHoldPortsFor` (`server/entry/edit-hold.ts`), which already exists. 403 `unattended`, 500 `unaskable`, 409 otherwise (`already-held`, `not-held`). Register both beside the PR-hold routes.
4. **The payload.** The controls need to know which branches are held, as `prHolds` tells the PR control. Add `editHolds` to `/api/board` the way `prHoldsViewFor` (`server/pr-hold-view.ts`) and `prHolds` (`contract/schema.ts:1587`) do: a view over the store for the branches the board shows, derived on every read through `editHold`, never persisted. Add the field to the contract schema with a default, so an older reader parses. `editHeldOnRow` and `editHeldOnBranch` already exist in `rules/edit-hold.ts`; read them before writing a new placement.
5. **The controls.** Amend and Hold for edit (or Lift edit hold) on the agent panel (`WorkerLogModal.tsx`, where `RestartTheWorker` sits at `:382`) and on the agent row menu (`rowMenuOf` in `lib/agent-rows/delivery-view.ts`; the fixed item set of a Fleet agent row is at `:435`). Always shown, disabled with the reason `amendAction` and `editHoldAction` return (see memory rule "No hidden UI"). Amend arms an instruction field first, as Hold arms a reason in `PrHoldControl.tsx`. No text, chip or control crosses its card's edge at any width; assert at 375 px.
6. **The controller gate** (`packages/domain/src/rules/controller-gate.ts`): add `'amend'`, `'edit-hold'` and `'edit-hold-lift'` to `ControllerAction`, `FinalAction`, `API_ROUTES` and the route table at `:369`, with `/api/edit-hold-lift` tried before `/api/edit-hold` (the order `ci-suite.ts:731` documents for `pr-hold-lift`), and add the three to the Exclude list of `controllerRefusal`. The refusal names the bundle: `plot-amend-command.mjs <branch> <instruction | ->` and `plot-ask.mjs edit-hold <branch>` / `edit-hold-lift <branch>`. The gate has no receipt escape for these, as for `pr-hold`.

### What the plan does not say, and the code requires

**The plan's changelog says the delivery placement shows a held branch with the hold's reason and age. No slice line names it.** Decide from `editHeldOnRow`/`editHeldOnBranch`: where they already carry reason and age, show them on the control's row line and report the placement as covered; where the placement needs a new section of `delivery-readings.ts`, leave it out and say so in the PR, so a person adds a slice rather than finding it half built.

**A listed `ControllerAction` also lives in the shell gate and in `ci-suite.ts`.** `skills/plot/scripts/plot-controller-gate.sh` is a launcher over the domain rule and should need no edit; `rules/ci-suite.ts:731-745` maps routes to action words and does. Run `grep -rn "pr-hold-lift"` over `packages/` and `skills/` and answer each hit for the three new words, because the gate's own tests (`test/reconcile/controller-gate.test.mjs`) fail on a route the table misses.

### The decisions the plan settles — do not re-derive them

**A separate `amend` controller, not an extended `continue`.** The board's Amend calls `amendSlice`; it never calls `continueOnDesk` directly and never `POST /api/continue`. `continue` answers a question and needs the marker; the agent panel shows Continue for a `waiting` worker and Amend for a slice in review, and a branch with a marker disables Amend with `question waiting — use Continue`.

**Controls never hide.** `amendAction` and `editHoldAction` answer `enabled` and a `reason`; the component decides nothing. A view state that cannot be asserted without a browser is a domain property not yet extracted. The unit tests assert the reasons, and one browser test proves the control shows one.

**`amend` never writes the person's record, and a person hold never refuses an amendment.** `amendTarget` has no `edit-held` arm (see the merged slice). So `amendAction` must not disable Amend for a held branch either: a held desk is exactly where a person wants to amend.

**Both routes refuse `PLOT_UNATTENDED=1` with 403 `unattended`, and the controller gate refuses a shell call with no receipt escape.** The gate exists because a master agent's hand edits are not reviewed as code. The bundles pass the gate and refuse an unattended caller, so a master agent working for a person reaches them and a fleet agent does not.

**fleetd reads both edit-hold files and never writes them.** The board is the writer, through the same ports `plot-ask.mjs edit-hold` uses; do not add a second writer (`one-*-writer` tests in `packages/fleet` hold this for other stores; add none here that weakens them).

**Rules carried over unchanged:** absent is not false. An unread edit-hold file holds as `edit-hold-unreadable` and shows as held; an unread state home answers the view with no reading, never an empty list shown as "no holds". Arrow functions for everything you write, TSDoc that states behaviour and not history, `Slice` and never `Wave` in new code.

### Done when

The plan's `<!-- tests: ... -->` block under *Board amend* is the specification. Write each test so it fails before the change:

- `packages/domain/test/amend-action.test.ts`: each disabled reason, and enabled for a dead worker with an open PR.
- `packages/board/test/unit/amend-route.test.ts`: 200 with the started pid, 403 `unattended` on an unattended board, 409 with the refusal's reason.
- `packages/board/test/unit/amend-control.test.ts`: the control renders disabled with its reason for a running worker.
- `packages/domain/test/controller-gate.test.ts`: `curl` `POST /api/amend` and `/api/edit-hold` from a shell refuse with no receipt escape and name the bundle.

Plus these, which a naive implementation passes without:

- `amendAction` for a branch with a person hold answers **enabled**. Catches reusing `restartWorker`'s `edit-held` check, which would refuse the second amend after a run died unpushed.
- The order of `amendAction`'s reasons equals `amendTarget`'s refusal order, one case per adjacent pair. Catches a button that says yes where the controller refuses.
- `/api/edit-hold-lift` is matched before `/api/edit-hold` in the gate and in `ci-suite.ts`, one case each. Catches the prefix match that names the wrong bundle.
- A 375 px browser case: the Amend field, its reason and the Lift button stay inside the agent panel's and row menu's edge. Catches overflow (memory rule "Content stays in its box").
- `/api/board` parses with no `editHolds` field (older server) and shows every branch's Hold, never "no holds". Catches a required field in the contract.

Plus the repo gates. This slice touches `packages/domain`, `packages/board` and the board bundle: run `pnpm build:board` to test locally and restore every generated path before you push (`scripts/check-no-bundle-diff.sh` refuses a committed bundle). Add a `.changeset/*.md` naming `plot` and `@plot-pm/board`, description first, `plan:` and `bumps:` last. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it must, pay for growth in the same change: remove shell elsewhere or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Before a hand fix of any PR, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.

The CLAUDE.md paragraphs the plan's Notes name (*The Master Agent Uses The Controllers*, *A Decision Reads The Index*, then `./scripts/check-agents-md.sh --write`) and the `skills/plot/scripts/README.md` row belong to this slice, because it is the last. Write them as current behaviour in the file's own measured style, and keep each paragraph one line.

### Scope guard

This branch owns: `amendAction` and `editHoldAction` and their tests, `packages/board/src/server/amend.ts`, `edit-hold-route.ts`, the route registrations in `server/index.ts`, the `editHolds` payload and its contract field, the controls in `WorkerLogModal.tsx` and `delivery-view.ts`/`menus.tsx`, the three gate entries in `controller-gate.ts` and `ci-suite.ts`, the CLAUDE.md and `AGENTS.md` paragraphs, and the changeset.

Not this branch: the edit-hold store, `editHold` and its readers (#3982); `endingAction` (#3990); the worker loop and prompts (#3997); `amendTarget`, `amendInstruction`, `amendSlice` and `plot-amend-command.mjs` (#4001). `continueTarget` and `restartWorker` stay unchanged. No other branch of this plan is in flight; verified at dispatch: #3982, #3990, #3997 and #4001 are MERGED.

If you find something the plan did not anticipate, report it rather than improvising outside scope. The delivery-placement gap above is one such finding already: it belongs in the PR description.
