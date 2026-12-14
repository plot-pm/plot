## Implementation brief — a-slice-is-cut-from-its-plans-base (slice: The hold is shown and the field is documented)

- **Plan (canonical):** `docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md` on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4229 merged
- **Branch:** `bug/slice-base-hold-and-template` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the review app)

This is slice 4 of 4 and the last. Slices 1 to 3 (`bug/slice-base-home-and-base` #4236, `bug/slice-base-every-cut` #4237, `bug/slice-base-pr-and-records` #4238) are merged, so every consumer of `Base:` reads it. This slice makes the hold visible and tells a person how to declare the field. `baseHoldReading` and `BASE_HOLD_NOTE` already exist in `packages/domain/src/rules/slice-base.ts`, and `readSliceBase` (`packages/domain/src/workflows/slice-base-reader.ts`) is the one reader. Do not re-implement either and do not edit them.

### What to build

Slice 1 added the `base-unreadable` queue hold, so fleetd starts no agent for a slice whose declared base ref is absent or unreadable. The Delivery tab does not show that hold yet: `sliceRowReading` answers *"approved — nobody has taken it"* with `dispatch: true` for such a slice, so a person sees an enabled Dispatch that fleetd then refuses. This slice carries the hold to the row and documents the field. Re-read the line numbers; earlier slices moved neighbouring code.

- **Contract field.** `AgentRowSchema` (`packages/board/src/contract/schema.ts`, beside `foreignReason`, about `:3389`) gains `baseHold: z.literal('base-unreadable').optional()`. Absent means no hold and is what an older server sends; a row without the field must still parse.
- **Scan site.** `rowsFromPulse` (`packages/board/src/server/fleet.ts:7167`) is synchronous, so it cannot call the reader. It takes a new map argument `baseHolds: Map<planFile, 'base-unreadable'>`, threaded the way `versions` is (the parameter at `:7183`, passed at its one production caller, `:9061`). The caller builds the map with one `readSliceBase` call per plan of the pulse, in the async code above the call, and the row build (`:7700-7933`, where `foreignReason` is set at `:7700` and spread at `:7933`) writes `baseHold` on every branch row of a held plan and on no row of another plan. The parameter is optional, as `versions` is, so the other callers (tests) keep compiling and read no hold.
- **Placement.** `sliceRowReading` (`packages/board/src/app/lib/agent-rows/slice-reading.ts:34-65`) widens its row type with `Partial<Pick<AgentRow, 'baseHold'>>`, as it does for `foreignReason`, and asks `baseHoldReading(rows)`. Where it answers a reading, the slice reads `held` with the note `base-unreadable — edit or remove Base:` and `dispatch: false`. The check runs after the foreign check and before `sliceHold`. The board decides nothing here: the domain rule answers and the component renders it.
- **Browser test.** One browser test proves the Delivery row shows the disabled Dispatch with its reason. Use the existing board browser-test fixtures for a held slice (read how the foreign-reason row is tested and copy that shape). It asserts what is *seen*; the decision is already unit-tested.
- **Templates and docs.** Add an optional `- **Base:** <!-- … -->` line to both `skills/plot/templates/plan.md` and `.plot/templates/plan.md`, beside `Sprint:`. The comment says: the field names the branch every slice of the plan is cut from and its PR targets, without `origin/`; leave it out for a plan whose slices start from the default branch; `ci.yml:5` runs pull-request CI only into `main` and `sprint/**`, so a slice PR into any other base gets no `validate` check; a base that is absent or unreadable holds the slice as `base-unreadable`, and the repair is to edit or remove `Base:`. Name the field in `skills/plot-idea/SKILL.md` (where it lists the optional status fields, about `:371`) and in the add step of `skills/plot-sprint/SKILL.md` (about `:348`, where the writer sets `Sprint:`). Keep the two templates in step: a test or gate may compare them, and `Base:` must appear in both.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **The server carries the answer; the browser does not re-derive it.** `sliceRowReading` is a pure browser-side function over row fields and cannot call the reader, which reads refs. A second derivation in the app would be a copy of the rule free to drift. The map is built from `readSliceBase`'s `held` answer with reason `base-unreadable`, the same answer the queue holds on.
- **Absent is not false, in both directions.** A plan whose base read fine, a plan with no `Base:`, and a plan the reader could not read at all must not all collapse to "no hold". Write `baseHold` only for a `held` answer with `base-unreadable`. A failed read writes no hold and no map entry; the row then reads as before, and fleetd's own tick still holds the slice. Do not invent a hold from a failed read here.
- **One call per plan, not per row.** The map is keyed by plan file. The scan is on a hot path; a call per branch row multiplies `Refs.remoteHead` reads by the slice count. Measured in the plan: a plan has several branch rows and one base.
- **The hold is derived each tick and never persisted.** Write nothing through `ports/refused-slices.ts`. The row's `baseHold` is recomputed on each scan, so it clears on the next scan after a person fixes the base.
- **The wording is already fixed.** `BASE_HOLD_NOTE` is `base-unreadable — edit or remove Base:`. Import it through `baseHoldReading`; do not retype the string in the app.
- **No hidden UI.** Dispatch always shows. It is disabled with the missing criterion as its reason, never removed.
- **The fields land last on purpose (`[decision-unused-until-declared]`).** No plan on `origin/main` holds `Base:`, and the templates that tell a person to declare it ship only now, after every consumer reads it. Do not add `Base:` to any plan, and do not name `sprint/plot-runs-as-typescript` in tests; use a fixture branch such as `integration/x`.
- **Carried rules:** a function you write is an arrow (`export const f = (…) => …`); a neighbour you pass through stays as it is, so do not convert `rowsFromPulse` (it is a declaration) or rewrite its body beyond the added argument and spread. TSDoc states what an export does, its parameters, its result and how it fails; reasoning goes to the commit message. The domain imports `zod` and nothing else outside `adapters/`. A controller never spawns, and the CI ratchet `One place reaches a process` must not grow.

### Done when

The plan's slice 4 test list is the specification. Each test fails before the change and runs with no host.

`packages/board` unit tests:

- `rowsFromPulse` with a `baseHolds` entry for one plan writes `baseHold: 'base-unreadable'` on every branch row of that plan and on no row of another plan. A call with no map writes no `baseHold`.
- `AgentRowSchema` parses a row without `baseHold`, and parses one with it; it refuses any other value.
- `sliceRowReading` for a slice whose rows all carry `baseHold` answers `held`, a note naming `base-unreadable`, and `dispatch: false`. A slice where only some rows carry it reads as before. A slice that also carries `foreignReason` keeps the foreign answer (the check order).

Browser test: one test asserts the disabled Dispatch shows the reason.

The assertions a naive implementation would pass without: **a plan with no hold gets no `baseHold` on any row** (catches writing the field on every row), **a hold on plan A leaves plan B's rows untouched** (catches a map read without the plan key), and **the foreign check wins over the base check** (catches the wrong placement order).

Plus: the bundles under `skills/plot/scripts/board/` are generated; never commit a rebuilt one (`check-no-bundle-diff.sh`). Add a changeset (`'plot': patch`, description first, `bumps:` block last; the plan names the Delivery tab hold and the `Base:` field in both templates, `plot-idea` and `plot-sprint` as changed behaviour, so list `plot-idea: patch` and `plot-sprint: patch`) and do not hand-edit versions. Where the skill docs change, update their `## Model Guidance` only if a step changes. The root README skills table needs no row. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not charged; if you find yourself editing one, stop and report.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/board/src/contract/schema.ts` (the one field), `packages/board/src/server/fleet.ts` (the `baseHolds` argument, its map at the caller and the row spread), `packages/board/src/app/lib/agent-rows/slice-reading.ts`, the matching unit and browser tests under `packages/board/`, `skills/plot/templates/plan.md`, `.plot/templates/plan.md`, `skills/plot-idea/SKILL.md`, `skills/plot-sprint/SKILL.md`, and the changeset.

It does not own `packages/domain/src/rules/slice-base.ts`, `workflows/slice-base-reader.ts`, `queue.ts`, `queue-reading.ts`, `origin-desk.ts`, `agent-loop.ts`, `plan-lookup.ts`, `plan-for-branch.ts`, `record-pr.ts` or `plot-open-pr.sh`; slices 1 to 3 own them. If the shared reader or `baseHoldReading` lacks an answer this slice needs, report it rather than editing it. No other branch of this plan is in flight, so no file collides. If you find something the plan did not anticipate, report it rather than improvising outside scope.
