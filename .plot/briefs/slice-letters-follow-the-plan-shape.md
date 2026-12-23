## Implementation brief — the-shape-gates-hold-approval (slice: Slice letters follow the shape)

- **Plan (canonical):** `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/slice-letters-follow-the-plan-shape` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Fourth of eight slices in heading order. It waits on `feature/a-plan-names-its-shape-field` (#4054), `feature/an-h-plan-is-refused-approval` (#4072) and `feature/a-shape-disagreement-takes-the-person-arm` (#4070), and by heading order on `feature/the-shape-gates-read-the-juror-letter` (#4066). All four have merged; verified on `origin/main` at `32e0a62b7` on 2026-12-09. Slices 5 to 8 do not wait on this slice, except that slice 5 (`feature/an-o-plan-names-its-domain-examples`) adds its O refusals to the same `approve` function after the review-channel switch.

### What to build

`approve` refuses a plan whose slice letters break the plan's rules, and this repository turns the gates on. Slices 1 to 3 built the level word, the two readers and the first four shape refusals. This slice adds the four refusals that read a letter on a slice, and it is the slice that sets `Shape gates: on` in `CLAUDE.md`, so after it merges the gates are live for every approval in this repository.

- **`shapeSliceRefusal`** is a new pure rule in `packages/domain/src/rules/shape-slice-refusal.ts`, an arrow function, with its test in `packages/domain/test/shape-slice-refusal.test.ts`. It takes the plan letter and the plan's slice letters and answers the first refusal with its next step, or `undefined`. In order:
  - `shape-i-slices` — an `I` plan with more than two slices. Next step: merge the slices to two, or change the letter and run the shape round again.
  - `shape-slice-letter-on-i` — an `I` plan with any slice letter. Next step: remove the slice letter, or change the plan's letter.
  - `shape-slice-letter-invalid` — a slice letter that is not `A` or `O`, or equals the plan's letter. Next step: write `A` or `O`, or remove it.
  - `shape-slice-exception-not-first` — a slice letter on any slice but the first. Next step: move the lettered slice first, or split the plan.
- **The plan letter** is the author's letter, or the juror's letter where the author reads `NONE` or `UNKNOWN` (`juror-only`, `[decision-unknown-is-absent]`, `[decision-unread-is-explicit]`). Where neither letter exists the rules are skipped (`[decision-shape-per-plan]`).
- **`approve` asks it from `shapeRefusal`** (`packages/domain/src/workflows/approve.ts`), after the `shape-h` block and before the function's final `return undefined`. Add the four reasons to `ApproveRefusal`, to the private `ShapeRefusal` union, to the `@returns` of `shapeRefusal` and to the throws list of `approve`. Keep the one call site: `[decision-refusal-order]` puts the four refusals after `shape-h` and before the review-channel switch, which the existing call site already gives.
- **The approve entry words each refusal in a closed `switch` on the reason** (`packages/board/src/server/entry/approve.ts`, the group that ends `The plan was not approved, nothing was merged and its phase is unchanged.` and that already holds `case 'shape-h':`). Add the four new cases to that group. Without them the refusal prints without the closing sentence, or `tsc` fails.
- **Plot's own config:** add `- **Shape gates:** on` to `## Plot Config` in `CLAUDE.md`, run `./scripts/check-agents-md.sh --write` to regenerate `AGENTS.md`, and add the config test described below.
- **Docs:** `skills/plot-approve/SKILL.md` names the four refusals beside the shape refusals slices 1 to 3 already named there. Bump `plot-approve` in the changeset.

The failure it fixes: a plan states how it slices (an `I` plan is two slices at most; an `A` or `O` exception belongs to the first slice) and nothing reads it. Today an `I` plan with five slices approves and a fleet receives a slice list the plan's own letter says is wrong.

### Decisions the plan settles — do not re-derive them

- **Where the slice letters come from — the plan's wording does not match `main`.** The plan says `shapeSliceRefusal` "reads `waves[].branches[].shape`". No such field exists: `NamedBranchLine` (`rules/slice-name.ts`) has `branch`, `deferred` and `spike`, and `plot-plan-meta.sh` emits no slice shape. What exists is `planShape(text).slices` (`rules/plan-shape.ts`): every branch line under `## Slices`, in file order, each `{ branch, shape? }` where `shape` is the `<!-- shape: X -->` annotation. Read the letters from there. `shapeReadingAt` already calls `planShape(planText)` for the author letter, so the least invasive route is to carry `slices` out of that same call (a field on `ShapeReading`, or beside it in `ApproveShape`) rather than parse the plan a second time or a second way. Whichever you choose, every caller that builds the reading must supply it — the approve workflow, the approve transition, the board's approve route and the entry — and a caller that omits it must fail to compile, as `approvalArm`'s shape parameter does (`[decision-who-sets-shape]`). Existing tests that build a reading literal and compare with `toEqual` need the new field; update them, do not loosen the comparison. Say in the PR which route you took and why. Report the plan's wording in the PR as a plan defect rather than editing the plan.
- **"First slice" and the count follow the branch lines, not the headings.** A slice is one branch, so the first slice is the first branch line of the file and the count is the number of branch lines (`[decision-shape-per-plan]`). `planShape(...).slices` is already in that order. A branch line that is deferred still counts; if you find a case where that changes an answer in this repository's plans, report it in the PR.
- **An annotation that names no `A` or `O` is invalid, not absent.** `normalizeShape` answers `NONE` for an empty annotation and `UNKNOWN` for one with no letter. A line with no annotation has no `shape` key and carries no slice letter. A line with an annotation that reads `NONE` or `UNKNOWN`, such as `<!-- shape: X -->`, carries a slice letter that is not `A` or `O`, so it answers `shape-slice-letter-invalid`. Absent is not false: reading it as "no letter" would pass the typo. This is this brief's reading of "a letter other than A or O"; the plan does not name the case, so a test holds it.
- **Rule order is the plan's order, and the first refusal wins.** An `I` plan with three branches and a slice letter answers `shape-i-slices`, not `shape-slice-letter-on-i`. A letter that is invalid on the second slice answers `shape-slice-letter-invalid`, not `shape-slice-exception-not-first`.
- **The rules are mechanical and stop there.** Whether a `V` plan's first slice is groundwork and whether an `A` plan's first slice is a tracer are judgements the lens applies (`[decision-skill-and-hooks]`, `[question-reject-in-script]`). Do not add either to `approve`.
- **The rules read at every level that reads, and `off` reads nothing.** `on`, `disagree` and `all` all ask `shapeSliceRefusal`; `off` returns before any letter is read, and an `approved` plan keeps its shape and is never asked (`[decision-gate-ladder]`, `[decision-approval-fixes-the-shape]`). Keep the existing phase guard at the `shapeRefusal` call site.
- **A slice letter is not a person-arm case.** A person who passes `--who` does not lift these four refusals, and they sit before the review-channel switch, so `demandPerson` never runs for them (`[decision-refusal-order]`).
- **`Shape gates: on` is the level this slice sets, and no higher.** `disagree` and `all` wait for step 2's tally, read by a person at a sprint close (`[decision-tally-reader]`). Do not set either.

**Rules carried over unchanged from related work:**

- **Absent is not false.** `NONE` and `UNKNOWN` are no letter, never `V`. A plan letter that is unreadable must not read as "no rule applies" where the juror read one: the juror letter counts under `juror-only`.
- **A refused shape never reaches a PR.** Slice 2's tests assert the PR-reading ports stay uncalled for a shape refusal; assert the same for each of the four.
- **Read the exit code, not the emptiness.** The config test reads the key through `plot-config.sh get`, and an absent key and an empty value both print nothing: the test must fail before the `CLAUDE.md` line exists.

### Done when

The plan's `## Slices` annotation for this slice is the specification. Write the tests first and see them fail where the plan says "fails before".

- `packages/domain/test/shape-slice-refusal.test.ts` (new): an `I` plan with three branches answers `shape-i-slices` and its detail names merging to two; an `I` plan with a slice letter answers `shape-slice-letter-on-i`; a `V` plan with a slice letter `V` or `I` answers `shape-slice-letter-invalid`; a `V` plan with an `A` letter on its second branch answers `shape-slice-exception-not-first` and its detail names moving it first; a `V` plan with an `A` letter on its first branch answers none; a `NONE` plan with no juror and a slice letter answers none; a `NONE` plan with juror `I` and three branches answers `shape-i-slices`.
- `packages/domain/test/workflows-approve.test.ts`, in the `approve — the shape reading` block (read its `disputed()`, `ready()` and `on()` helpers first): `approve` under `on` refuses the `I` plan with three branches (fails before: approves).
- `test/reconcile/config.test.mjs`: `skills/plot/scripts/plot-config.sh get "Shape gates"` in this repository prints `on` (fails before: empty).
- Added by this brief, each catching a naive implementation:
  - an `I` plan with three branches and a slice letter answers `shape-i-slices`, which catches the four rules asked out of order.
  - a `V` plan with an invalid letter on its second branch answers `shape-slice-letter-invalid`, which catches `not-first` asked before `invalid`.
  - an annotation `<!-- shape: X -->` on a `V` plan answers `shape-slice-letter-invalid`, which catches an annotation that reads `UNKNOWN` treated as no letter.
  - a plan letter equal to the slice letter (`A` plan, `A` on its first slice) answers `shape-slice-letter-invalid`, which catches a check of `A or O` alone.
  - a plan whose author reads `NONE` and whose juror reads `V`, with an `A` letter on its second branch, answers `shape-slice-exception-not-first`, which catches a plan letter read from the author alone.
  - `approve` under `disagree` and under `all` refuses each of the four, and under `off` approves the same plan, which catches a refusal wired to `on` alone or left on under `off`.
  - an `approved` plan with an `I` letter and three branches is not refused, which catches a check that ignores the phase guard.
  - `shape-h` still wins: an `H` plan with a bad slice letter refuses `shape-h`, and an unreadable juror file refuses `shape-juror-unreadable`, which catches the new block placed above `shape-h` or the readability refusals.
  - a refused slice letter leaves every PR-reading port uncalled and writes nothing; a `--who` handle does not lift it.
  - the entry under `PLOT_UNATTENDED=1` (`packages/board/test/unit/approve.test.ts`) refuses a plan with a bad slice letter with the detail followed by `The plan was not approved, nothing was merged and its phase is unchanged.`, which catches a missing `case` in the closed `switch`.

Plus: the repo's gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; it selects the related tests and typechecks of the changed packages and the `scripts/check-*.sh` gates. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`. Setting `Shape gates: on` changes this repository's own approvals: if a local check or a test that reads this repository's `CLAUDE.md` now refuses a plan, fix the fixture, never the key.

`CLAUDE.md` changes, so run `./scripts/check-agents-md.sh --write` and commit the regenerated `AGENTS.md`; CI refuses a mirror that differs. The slice changes no `.sh` file, so `scripts/check-shell-lines.sh pr` has nothing to count; if a change adds shell, pay for it in the same change. The generated bundles under `skills/plot/scripts/board/` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` to test locally and restore the generated paths before you push. Add the changeset `.changeset/slice-letters-follow-the-plan-shape.md` for package `plot`, `patch`, description first, then a comment block with the `plan:` line and `bumps:` `skills:` `plot-approve: patch`; copy the shape of a file in `.changeset/`. The description says that an approval under `Shape gates` refuses an `I` plan with more than two slices, a slice letter on an `I` plan, a slice letter other than `A` or `O`, and a slice letter on any slice but the first, and that this repository sets `Shape gates: on`. `./scripts/check-changeset-packages.sh` must pass.

Code rules no gate holds outside `packages/domain/src/`: every function you write is an arrow, including helpers in `packages/board` and in tests. A TSDoc block says what an export does, its parameters, its return and how it fails, and carries no history; the reasoning goes in the commit message. Say `Slice`, never `Wave`, in new code and text (`./scripts/check-prose-says-slice.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/shape-slice-refusal.ts` and its test, `packages/domain/src/rules/shape-reading.ts` or `approve.ts` only as far as carrying the slice letters needs, `packages/domain/src/workflows/approve.ts` and its test, the four new `case` lines in `packages/board/src/server/entry/approve.ts` with their test in `packages/board/test/unit/approve.test.ts`, the `Shape gates: on` line in `CLAUDE.md` with the regenerated `AGENTS.md`, `test/reconcile/config.test.mjs`, `skills/plot-approve/SKILL.md`, and the changeset. Nothing else.

In flight beside it, and what they hold: slice 5 `feature/an-o-plan-names-its-domain-examples`, slice 6 `feature/the-plan-card-names-the-shape-refusal`, slice 7 `feature/implement-reports-shape-drift` and slice 8 `feature/the-lens-applies-the-slicing-rule` wait only on step 2 and may run beside this one. Slice 6 needs the first shape refusal as a domain value for the card's `shape-refused` reason: do not export `shapeRefusal` for it here, and say in the PR if you see that slice 6 needs a shape this slice should have chosen. Slice 5 adds its O arm to `approvalArm` and its O refusals after the review-channel switch, so keep your block self-contained after `shape-h`. `packages/domain/src/transitions/plan.ts` and the board's approve route (`packages/board/src/server/approve.ts`) ask no shape refusal today; leave them, and report in the PR if you find that either lets a plan with a bad slice letter through a path the workflow refuses. Carrying the slice letters in the reading touches their callers only to pass the value through.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
