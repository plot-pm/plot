## Implementation brief — a-person-holds-a-pr-until-a-person-lifts-it (slice: The board holds and lifts a PR)

- **Plan (canonical):** docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md on main
- **Approved:** 2026-12-06, jwloka, plan-PR #3947 merged
- **Branch:** `bug/the-board-holds-and-lifts-a-pr` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is reviewed as code; `Auto-review` is on

Order: this is the fourth slice. Slices 1 to 3 are merged (#3949 the record, #3957 every merge refuses, #3959 the loop). The fifth slice, `bug/the-gate-refuses-a-shell-merge-of-a-held-pr`, waits on this one and also edits `controller-gate.ts`.

### What to build

PR #3940 was converted to draft by a person at 21:53 UTC. The agent loop marked it ready at 22:27, and fleetd's merge arm merged it at 22:58. The record, the rule, the merge refusals and the loop's behaviour exist on `main`. A person still has no way to write the record from the board, and no row shows it. This slice adds three things:

1. **Two routes.** `POST /api/pr-hold {"pr":<n>,"reason":"<text>"}` and `POST /api/pr-hold-lift {"pr":<n>}`. They call `prHoldAt` and `prHoldLiftAt` (`packages/domain/src/workflows/pr-hold.ts`) through `prHoldPortsFor` (`packages/board/src/server/entry/pr-hold.ts`), which already exist. Copy the shape of `packages/board/src/server/release-hold-route.ts`: same-origin check, JSON body, `callerOf({unattended})`, a status map (`unattended` 403, `unaskable` 500, other refusals 409), and a registration beside `handleReleaseHold` in `packages/board/src/server/index.ts:325`. Validate `pr` as a positive integer and answer 400 otherwise.
2. **The gate's refusal of both routes from a shell, with no receipt escape.** `release-hold` and `release-hold-lift` are the model, and each is a named place. Add `pr-hold` and `pr-hold-lift` to every one: `ControllerAction` and `API_ROUTES` and the `ENDPOINT` map and `finalControllerRefusal`'s command line (`rules/controller-gate.ts`), `GatedAction` and `ROUTE_ACTION` (`rules/ci-suite.ts`, longest route first so `/api/pr-hold-lift` is tried before `/api/pr-hold`), and the two `release-hold` branches in `packages/board/src/server/entry/gate.ts`. The refusal names `node …/board/plot-ask.mjs pr-hold <pr>` and `pr-hold-lift <pr>`. Both verbs exist in `plot-ask.mjs` already (`entry/main.ts`).
3. **The row.** `prHoldAction(row, hold)` and the line functions in `rules/pr-hold-person.ts`, a hold reading in the board payload, and the Hold / Lift control on every open PR row of the Delivery tab.

### Settled decisions — do not re-derive them

**The row logic is a domain function, and no `.tsx` decides it.** `prHoldAction` returns which control shows, whether it is enabled and the disabled reason. Hold on an open unheld row is enabled. Lift on a held row is enabled. Hold on a merged or closed row is disabled with the reason `merged` or `closed`. CLAUDE.md, "Every rendered state is a domain property": a decision made in a component can be tested only by rendering it, and that is how 42 of 43 browser tests came to start a board server. The component renders what the function returns.

**A control never hides.** Every open PR row shows Hold or Lift, never neither. Where it cannot act, it is disabled and its reason is shown (memory: no hidden UI).

**A held row reads `held by <by> since <HH:MM UTC> · <reason>`**, written by a domain function beside `releaseHoldRowLine`, and reuses `holdClock`. A row held as `pr-hold-unreadable` has no `by` and no `since`: its line says the hold file does not read, and the control offered is Lift. `prPersonHold` returns `since` as the record's `at` string, so parse it to epoch ms for `holdClock`; an unparseable `at` prints without a time and does not throw.

**A held row is placed under *Waiting on you*.** The placement is `rules/delivery-placement.ts` (`DeliveryItem`, `YOU_CASES`, the `personComment` arm at `:372` is the nearest precedent). Add a `held` field to the item and a case. Do not read `held` from the draft flag.

**A draft that is not held shows `a draft does not hold this PR`.** A person who converts a PR to draft on the host learns where the hold is. The plan's `[question-draft-provenance]` is answered: the loop may still lift a draft it did not open, and this line is the answer to the person.

**The board reads the record and never keeps a copy.** `release-hold-view.ts` and `board.ts:3100` are the model for a server-side view that reads the file per request and puts the reading in the payload (`board.ts:3484`). One file per PR, so read `.plot/state/pr-hold/<pr>.json` for each open PR number in the payload and send `{pr, holds, word, since, by, reason}` only for a PR that holds. A missing file sends nothing, and the control shows Hold. The record is per clone; this is `[risk-per-clone]`, accepted in the plan.

**The record and the rule are done.** Do not change `prPersonHold`, the store or the adapter. A change there reopens slice 1. The index never says no: an absent row in the payload means no hold was read, so the control reads Hold and `prHoldAt` makes the real decision (`already-held` is the answer to a stale view).

### Rules carried over unchanged

- A shell reaches no route of this slice. The gate's refusal has no receipt escape, and the bundle refuses `PLOT_UNATTENDED=1`.
- Read the exit code, never the emptiness, for `plot-ask.mjs`.
- A function you write is an arrow (CLAUDE.md, "Arrow functions, not declarations"). Do not rewrite a neighbour.
- Content stays in its card at every width: no text, chip or control crosses the card's edge. Assert the new line and control at 375 px (memory: content-stays-in-its-box).

### Done when

The plan's slice tests are the specification:

- `packages/domain/test/pr-hold-action.test.ts` (new, fails first because `prHoldAction` does not exist): Hold enabled on an open unheld row; Lift on a held row; Hold disabled with `merged` and with `closed`; the held line for a `person-hold` and for `pr-hold-unreadable`; the draft line only on an unheld draft.
- `packages/domain/test/controller-gate.test.ts`: `curl -X POST …/api/pr-hold` and `…/api/pr-hold-lift` refuse with no receipt escape and name `plot-ask.mjs pr-hold`. Add the case that `/api/pr-hold-lift` is not read as `/api/pr-hold` (it catches a route table in the wrong order), and the case that a GET of either route is not refused.
- A route test, modelled on the release-hold route's: 403 cross-origin, 400 for a bad `pr`, 403 `unattended`, 409 `already-held` and `not-held`, 200 with the record's fields.
- One board test that the Lift control shows the domain's line. That is the one test that proves the row shows what the function decided.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` (from the repo root) before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and not `test:e2e`. Add a `.changeset/*.md` for `plot`, patch, only if the plan's Docs slice has not yet placed one: the plan names one changeset for the whole plan, so check `.changeset/` for one naming this plan before you write a second. Do not commit a rebuilt board bundle; `scripts/check-no-bundle-diff.sh` refuses it.

This slice should touch no `.sh` file. If it does, `scripts/check-shell-lines.sh` refuses growth: remove shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the files named above: `packages/board/src/server/` (the route, its registration, the payload view, `entry/gate.ts`), `packages/domain/src/rules/pr-hold-person.ts` (additions only), `rules/controller-gate.ts`, `rules/ci-suite.ts`, `rules/delivery-placement.ts`, the Delivery row components under `packages/board/src/app/`, and their tests.

It does not own: the record, `workflows/pr-hold.ts`, the merge refusals, the loop (slices 1 to 3), and the shell-merge refusal for `gh pr merge <n>` (slice 5, `bug/the-gate-refuses-a-shell-merge-of-a-held-pr`). `CLAUDE.md` and `AGENTS.md` prose and the `scripts/README.md` row belong to the plan's Docs item; do not edit them here unless the plan's Docs item has no owner when you finish, and then say so in the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
