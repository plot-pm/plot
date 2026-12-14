## Implementation brief — a-slice-is-cut-from-its-plans-base (slice: The home and the base are two answers)

- **Plan (canonical):** `docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md` on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4229 merged
- **Branch:** `bug/slice-base-home-and-base` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the review app)

This is slice 1 of 4. Slices 2 (`bug/slice-base-every-cut`), 3 (`bug/slice-base-pr-and-records`) and 4 (`bug/slice-base-hold-and-template`) wait on it and read what it adds. No caller reads the new answers in this slice, so a plan without `Base:` behaves exactly as before.

### What to build

Issue #4216: dispatch cut four of seven slices of `plot-runs-as-typescript-on-node-26` from `origin/main`, and `plot-open-pr.sh` chose base `main` for a slice on the sprint branch. The cause is one value answering two questions. `planBaseOf` (`packages/domain/src/rules/slice-base.ts`) returns `''` at once where `origin/<default>` holds the plan file, and `''` is both the plan's home (where the plan file, its records and its briefs live) and its slice base (where a desk is cut and a PR goes). A plan has no way to declare an integration branch.

This slice adds every domain answer the later slices consume and wires none of them:

- `Base:` field. `- **Base:** <branch>` in `## Status`, optional, one branch name without `origin/`. Parse it in `packages/domain/src/entities/plan.ts` and carry it as `PlanRecord.base` through `ports/plan-store.ts` and the plan store, the way `sprint` is carried. A plan without the line reads `base: ''` and everything else is as before.
- `sliceBaseOf` in `rules/slice-base.ts`. Pure, takes readings as values. Answers `{ kind: 'based', home, base }` or `{ kind: 'held', home, reason: 'base-unreadable', declared }`. The home is today's `planBaseOf` answer unchanged. The base is the declared base where the plan has one, else the home. `BasedPlan` gains `home` beside `base`. A declared base wins on a sprint-held plan too: the home stays the sprint branch, the base is the declared one. `chooseSprintPlans` keeps working for plans without `Base:`.
- `wrongCut` and `recordedBaseOf` in the same module. `wrongCut` takes `declaredBase` (`null` for no `Base:`), `branchExists` and `recorded` (`{kind:'recorded', base}`, `{kind:'none'}`, `{kind:'unread'}`) and answers `ok`, `base-mismatch` or `base-unreadable`. `recordedBaseOf` parses a `Plot-Base` trailer value (`integration/x@0123abc` gives `integration/x`; no `@<sha>` gives the whole value; empty gives none).
- `baseHoldReading` in the same module: every row carrying the hold answers `held`, the note `base-unreadable — edit or remove Base:` and `dispatch: false`; no row held answers `null`.
- `base-unreadable` queue hold in `rules/queue.ts`: add it to `QueueHold`, to `QUEUE_HOLDS` (in `whyNotReady`'s test order, after `waits` and before `slice-unnamed`) and to `whyNotReady`, derived from a new field on `QueuedSlice` on the `prior-unknown` model. Add `'base-unreadable': 'queue'` to `HOLD_SCOPE` (`packages/fleet/src/server/entry/registryd-main.ts`, about line 4612), because that record is total and `tsc` refuses a `QueueHold` member it lacks. Give the new `QueuedSlice` field a default wherever slices are built so no existing caller changes.
- The shared reader, in `packages/domain/src/workflows/`. It reads through the `Refs` port (`remoteHead`) and the plan record, spawns nothing, and hands values to `sliceBaseOf`, as `brief-ref.ts` and `plan-walk-branches.ts` do. It reads `Base:` from the plan file on `origin/<home>`, never from a desk's tree. Slices 2 to 4 call it from board and fleet; nothing calls it yet.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Only an absent or unreadable base ref holds the slice.** The reader asks `Refs.remoteHead(base)` (`ports/refs.ts`, `present | absent | unknown`). `absent`, `unknown` and a failed call answer `base-unreadable`; `present` answers the base. **No containment check:** a freshly cut integration branch with no commits is contained in `origin/main`, so a containment test would hold the first slice the plan exists to serve. A merged and not deleted base is still cut from, which is harmless. A test pins this: a present base that `origin/main` contains answers the base. **No `Refs.resolve`:** it merges an absent ref and a failed read into one failure.
- **The hold is derived each tick and never persisted.** Do not write through `ports/refused-slices.ts`: that set is cleared only by a person's dispatch, and a hold the next fetch can lift must not wait for a person. The test: `whyNotReady` answers `base-unreadable`, then `null` once the base ref reads present on the next pass, with no record written.
- **Home and base are separate fields, and the home is not "the base without Base:".** Without `Base:` both values equal `planBaseOf`'s answer. A consumer reads the one its question names. Slice 2 moves `briefRefOf` onto the home and adds `QueuedSlice.home`; do not do that here.
- **`wrongCut` compares names, never ancestry.** A slice cut from a fresh integration branch with no commits and a slice cut from `main` have the same history once another slice lands on the integration branch. A recorded name equal to the declared base answers `ok`, also after other slices landed on the base. `none` (a branch claimed before this change) answers `ok`, so no old branch is refused. A plan without `Base:` answers `ok` and asks no reading. No local branch answers `ok`.
- **`dispatch.ts:375` and `implement.ts:186-189` are not causes.** The `dispatch` workflow has no production caller. Leave both unchanged.
- **Do not name `sprint/plot-runs-as-typescript`** in the rule or tests. Use a fixture branch such as `integration/x`. Do not edit the conversion plan or add `Base:` to any plan.
- **Carried rules:** absent is not false (an unread reading never answers `ok` or a base); branch on the answer's kind, not on emptiness; new code in the domain is an arrow function (`export const f = (…) => …`); TSDoc states what an export does, its parameters, its result and how it fails, and leaves the reasoning to the commit message; `@plot-pm/domain` imports `zod` and nothing else outside `adapters/`.
- **Do not touch the templates or skill docs.** The `Base:` line in both plan templates and the `plot-idea` and `plot-sprint` text land in slice 4, so a plan with `Base:` exists only once every consumer reads it.

### Done when

The plan's slice 1 test list is the specification. In `packages/domain/test/slice-base.test.ts`, each failing before the change:

- `sliceBaseOf`: main-held plan with `Base` and `remoteHead` present answers home `''` and the declared base; `absent`, `unknown` or a failed call answers held `base-unreadable` and never base `''`; no `Base` gives home and base equal to `planBaseOf`'s answer; a sprint-held plan with `Base` keeps its sprint home and takes the declared base; the reader reads `Base` from the plan on `origin/<home>` and not from a desk copy lacking the field; a present base that `origin/main` contains answers the base.
- `wrongCut`: recorded equals declared gives `ok`; same after the base gained other slices' commits gives `ok`; recorded `main` for `Base: sprint/x` gives `base-mismatch`; `none` gives `ok`; `unread` gives `base-unreadable`; no local branch gives `ok`; no `Base` gives `ok` and asks no reading.
- `recordedBaseOf`: the three cases above.
- `baseHoldReading`: all rows held, and no row held.
- Queue: `whyNotReady` gives `base-unreadable` for a held slice and `null` once the ref reads present, with no record written; `QUEUE_HOLDS` lists it in `whyNotReady`'s order.
- Plan parser test: reads `Base`, and reads a plan without it as before.

The assertion a naive implementation would pass without: **"a present base that `origin/main` contains answers the base"** catches a containment check, and **"never base `''` on absent"** catches a silent fall back to the default branch.

Plus: `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` and the `registryd-main.ts` typecheck (`pnpm run typecheck`) must pass, since `HOLD_SCOPE` is total. Add a changeset (`'plot': minor`, description first, `bumps:` block last, skill `plot: minor`) as the plan's Docs-to-update line names; do not hand-edit versions. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. This slice touches no `.sh` file, so `check-shell-lines.sh` is not charged; if that changes, growth is paid for in the same change by removing shell elsewhere or asking the domain through a bundle. Never commit a rebuilt board bundle (`check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/entities/plan.ts`, `packages/domain/src/ports/plan-store.ts` (and the plan store adapter that parses `Sprint:`), `packages/domain/src/rules/slice-base.ts`, `packages/domain/src/rules/queue.ts`, one new file in `packages/domain/src/workflows/`, the `HOLD_SCOPE` entry in `packages/fleet/src/server/entry/registryd-main.ts`, `packages/domain/test/slice-base.test.ts` and the queue and parser tests, and the changeset.

It does not own `queue-reading.ts`, `origin-desk.ts`, `performer-shell.ts`, `worker-loop.ts`, `agent-loop.ts`, `plan-lookup.ts`, `plan-for-branch.ts`, `record-pr.ts`, `brief-ref.ts`, `fleet.ts`, `schema.ts`, the templates or the skill docs. Those belong to slices 2 to 4. No other slice branch of this plan exists on origin at dispatch. If you find something the plan did not anticipate, report it rather than improvising outside scope.
