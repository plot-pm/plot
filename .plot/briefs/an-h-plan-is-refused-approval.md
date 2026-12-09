## Implementation brief — the-shape-gates-hold-approval (slice: H plan is refused)

- **Plan (canonical):** `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/an-h-plan-is-refused-approval` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Third of eight slices in heading order. It waits on `feature/a-plan-names-its-shape-field` (#4054) and `feature/a-plan-names-its-shape-lens` (#4064) and, by heading order, on `feature/the-shape-gates-read-the-juror-letter` (#4066) and `feature/a-shape-disagreement-takes-the-person-arm` (#4070). All four have merged. Slice 4 (`feature/slice-letters-follow-the-plan-shape`) waits on this slice and inserts its four slice-letter refusals after the one built here, in the same function.

### What to build

`approve` refuses a plan that either shape letter reads as H, and the refusal tells the author how to leave the refusal. Slices 1 and 2 built the readers, the level word and the first three shape refusals; this slice adds the first refusal that reads a letter's value rather than its readability.

- `ApproveRefusal` (`packages/domain/src/workflows/approve.ts:21`) gains `shape-h`, and the private `ShapeRefusal` union (`:563`) gains it too.
- `shapeRefusal(slug, shape)` (`:575`) already answers `shape-gates-unrecognised`, then returns `undefined` under `off`, then answers `shape-juror-ambiguous` and `shape-juror-unreadable`. After those two, and before its final `return undefined`, it answers `shape-h` where the author letter is `H` or the juror reading is `{ juror: 'letter', letter: 'H' }`. Call site `:362` stays as it is: it asks the function once, after `slice-unnamed` and before the review-channel switch, which gives the plan's `[decision-refusal-order]` for free (`state-*`, `slice-unnamed`, `shape-gates-unrecognised`, `shape-juror-ambiguous`, `shape-juror-unreadable`, `shape-h`, then the review-channel switch). Do not add a second call site.
- The detail names which letter reads H (`author H`, `juror H`, or both), says the plan is replaced by separate plans with one shape each, made through `/plot-idea` per part, and says that where the juror's H is wrong the way out is to amend the plan and run the shape round again, which writes round N+1. It names no `/plot-reslice`, which repairs a slice heading with several branches and does not apply.
- The approve entry words each refusal in a closed `switch` on the reason (`packages/board/src/server/entry/approve.ts:618-623`, the group that ends `The plan was not approved, nothing was merged and its phase is unchanged.`). Add `case 'shape-h':` to that group. If `tsc` shows the switch is exhaustive, it fails to compile until you do; if it has a default, the refusal prints without the closing sentence, which is the defect to avoid.

The failure it fixes: an H plan carries complexity on all three layers (UI, domain, integration), and approving it hands a fleet one slice list that no single agent can hold. Today it approves like any other plan; nothing reads the letter. The story decided that an H plan is split before it starts (`[decision-h-needs-slicing]`, `[decision-h-parts-are-plans]`).

What exists on `main` to build on (verified at `c2498bee2`, 2026-12-09): `ApproveShape` is `ArmShape` (`{ gates: 'off' }` or `{ gates: 'on' | 'disagree' | 'all', reading }`) or `{ gates: 'unrecognised', word }`; `ShapeReading` is `{ author: ShapeRead, juror: JurorReading }` (`packages/domain/src/rules/shape-reading.ts`); `ShapeRead` is a letter or `NONE` or `UNKNOWN` (`rules/plan-shape.ts:17`). `approve` already skips `shapeRefusal` for a plan whose phase is `approved`. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **"Either letter" is the rule, and it reads the juror letter even where the author wrote none** (`[decision-h-needs-slicing]`, `[decision-unread-is-explicit]`). A plan whose author line reads `NONE` or `UNKNOWN` and whose juror reads H is refused. Reading only `shapeAgreement`'s `agree` or `disagree` answers misses exactly this case: `juror-only` and `author-only` are not agreements, and an H letter in either position is still an H plan. Read the two fields directly. This is also why the test list below carries `author NONE with juror H` and `author UNKNOWN with juror H`: an implementation that gates on `shapeAgreement(reading) !== 'unread'` passes `V`/`H` and fails those two.
- **The refusal sits at every level that reads, and none that does not** (`[decision-gate-ladder]`). `on`, `disagree` and `all` all refuse; `off` reads no letter and refuses nothing, so a repository that never set the key sees no new refusal. This is why `shapeRefusal` returns `undefined` for `off` before it reads either letter, and the H check belongs after that line, not before it.
- **H is not a person-arm case.** A disagreement takes the person arm because a person can resolve it by naming a handle. An H plan is not resolved by a name: it is replaced. A person who passes `--who` does not lift `shape-h`. The refusal sits before the review-channel switch, so `demandPerson` never runs for it. Test it: an H plan with a declared `who` refuses `shape-h` as well.
- **H is refused whatever the other letter says** (`[decision-h-needs-slicing]`). A plan with author `V` and juror `H` disagrees, which under `disagree` would take the person arm; the H refusal is asked first and wins. The detail names the juror's H, because the author's letter would read as the plan passing.
- **The refusal reads the head and the newest round only** (`[decision-gate-reads-the-head]`, `[decision-letter-is-the-newest-round]`). Slice 1 already does this; do not re-read the juror files here. A round 1 file that reads H beside a round 2 file that reads V reads V.
- **An approval keeps its shape** (`[decision-approval-fixes-the-shape]`). `shapeRefusal` is not asked for a plan whose phase is `approved` (`:362`); keep that. A test holds it: an already `approved` plan whose juror reads H is not refused.
- **No new config key and no change to `CLAUDE.md`.** Slice 4 sets `Shape gates: on` in this repository's `## Plot Config`, and its config test relies on the key being absent until then. Until slice 4 lands this refusal is reachable only where a project turns the key on.

**Rules carried over unchanged from related work:**

- **Absent is not false.** `NONE` is no letter, never `V`. The H check must not treat an absent or unreadable letter as "not H" and then pass a plan that the juror read as H.
- **A refused shape never reaches a PR.** Slice 2's test asserts the PR-reading ports stay uncalled for the three juror refusals; assert the same for `shape-h`.
- **The first refusal wins.** An ambiguous round with an H author refuses `shape-juror-ambiguous`, not `shape-h`; an unreadable juror file with an H author refuses `shape-juror-unreadable`. Both orders are in the plan and both are cheap to get backwards.

### Done when

The plan's `## Slices` annotation for this slice is the specification. Write the tests first and see them fail where the plan says "fails before".

- `packages/domain/test/workflows-approve.test.ts`, in the `approve — the shape reading` block (it already holds `disputed()`, `ready()` and `on()` helpers; read them before adding new ones): a draft plan with `Shape H` under `on` refuses `shape-h` and the detail names separate plans (fails before: approves); author `V` with juror `H` refuses `shape-h`; author `NONE` with juror `H` refuses `shape-h`; author `UNKNOWN` with juror `H` refuses `shape-h`; shape `V` with juror `V` approves; shape `H` with `Shape gates` off approves; shape `H` with an unnamed branch refuses `slice-unnamed`.
- Added by this brief, each catching a naive implementation:
  - author `H` with no juror (`author-only`) refuses `shape-h`, which catches a check that reads only the juror.
  - author `H` under `disagree` and under `all` refuses `shape-h`, which catches a check wired to `on` alone.
  - author `H` with a declared `who` still refuses `shape-h`, which catches an H refusal placed after the person arm.
  - author `H` with an ambiguous round refuses `shape-juror-ambiguous` and with an unreadable juror file refuses `shape-juror-unreadable`, which catches the H check placed above the two readability refusals.
  - an `approved` plan whose juror reads `H` does not refuse, which catches a check that ignores the phase guard at `:362`.
  - a refused `shape-h` leaves every PR-reading port uncalled and writes nothing.
  - the detail of a juror H names `juror H` and the round to re-run; the detail of an author H names `author H`.
- `packages/board/test/unit/approve.test.ts`: the entry under `PLOT_UNATTENDED=1` refuses an H plan with the `shape-h` detail followed by `The plan was not approved, nothing was merged and its phase is unchanged.`, which catches the missing `case 'shape-h'` in the closed `switch`. Build the juror file at the plan PR's head with `refsFixture`, as slice 2's tests do.

Plus: the repo's gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; it selects the related tests and typechecks of the changed packages and the `scripts/check-*.sh` gates. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`. The slice changes no `.sh` file, so `scripts/check-shell-lines.sh pr` has nothing to count; if a change adds shell, pay for it in the same change. The generated bundles under `skills/plot/scripts/board/` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` to test locally and restore the generated paths before you push. Add a changeset `.changeset/an-h-plan-is-refused-approval.md` for package `plot`, `patch`, description first and the `plan:` line in the comment block (copy the shape of a file in `.changeset/`); the description says that an approval under `Shape gates` refuses a plan that either the author letter or the blind juror letter reads as H and names the split into separate plans. `./scripts/check-changeset-packages.sh` must pass. `CLAUDE.md` is not changed, so `AGENTS.md` does not regenerate.

Code rules no gate holds outside `packages/domain/src/`: every function you write is an arrow, including helpers in `packages/board` and in tests. A TSDoc block says what an export does, its parameters, its return and how it fails, and carries no history; the reasoning goes in the commit message, and the `@returns` of `shapeRefusal` and the throws list of `approve` (`:286`) gain `shape-h`. Say `Slice`, never `Wave`, in new code and text (`./scripts/check-prose-says-slice.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/workflows/approve.ts`, its tests, the `case 'shape-h'` line in `packages/board/src/server/entry/approve.ts` with its test in `packages/board/test/unit/approve.test.ts`, and the changeset. Nothing else.

In flight beside it, and what they hold: slice 4 `feature/slice-letters-follow-the-plan-shape` waits on this branch and adds four refusals to the same `shapeRefusal` and the same `switch` group, so keep `shape-h` as one self-contained block with a comment-free seam after it, and do not reorder the other three refusals. Slice 5 `feature/an-o-plan-names-its-domain-examples`, slice 6 `feature/the-plan-card-names-the-shape-refusal` and slice 7 `feature/implement-reports-shape-drift` wait only on step 2 and may run beside this one. Slice 6 will need the first shape refusal as a domain value for the card's `shape-refused` reason: do not export `shapeRefusal` for it here, and say in the PR if you see that slice 6 needs a shape this slice should have chosen. `packages/domain/src/transitions/plan.ts` and the board's approve route (`packages/board/src/server/approve.ts`) ask no shape refusal today; leave them, and report in the PR if you find that either lets an H plan through a path the workflow refuses.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
