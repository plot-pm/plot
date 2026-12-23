# Plot's protocols have formal models

> Four TLA+ models of Plot's protocols, checked with TLC, land with this plan in `docs/domain/model/`. They found ten things, three of them bugs that reproduce against the shipped bundles. The slices fix what the models found, each against the model row and the sandbox scenario that shows it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4303
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Shape:** O — domain logic: the invariant that a booking decides on the plan text it writes onto, held by every command that writes onto the default branch; the concrete domain examples come first, as the sandbox scenarios of `repro-booking.sh` and the TLC traces in `docs/domain/model/`
- **Approved:** 2026-12-19, jwloka, plan-PR #4304 merged
- **Started:** 2026-12-19, Jan Wloka, `bug/the-delivery-checks-the-plan-it-books`
- **Started:** 2026-12-20, Jan Wloka, `bug/needs-design-decides-on-what-it-books`
- **Started:** 2026-12-20, Jan Wloka, `bug/the-other-bookings-are-read`
- **Started:** 2026-12-21, Jan Wloka, `bug/the-skills-claim-excludes`
- **Delivered:** 2026-12-21
- **Released:** 2026-12-21, v3.2.0

## Changelog

- `plot-deliver` refuses a delivery when the plan on the default branch names a slice that has not merged, also when the caller's checkout is behind.
- `plot-needs-design` moves only a Draft plan to Design, and leaves a written Spec section as it is, also when the caller's checkout is behind.
- The implement skill claims a slice branch with a commit of its own, so a second session's claim is rejected.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The fix slices change `packages/board/src/server/entry/deliver.ts` and `needs-design.ts`, which the board's deliver and needs-design routes call; the bundles are rebuilt on `main` after each merge. -->

## Motivation

Plot's unit tests check each function. The bugs below sit between functions that are each right: a decision taken on one copy of a plan and written onto another, a check apart from its write, a crash between two steps. A model checker tries every order of such steps inside small bounds and prints the shortest sequence that breaks a property.

The study in [`docs/domain/model/`](../domain/model/README.md) wrote four models from the code at `76bd0003b` and ran 40 TLC jobs. Its README has every finding with the line of code and the model row. In short:

- **Reproduced against the shipped bundles** (`bash docs/domain/model/repro-booking.sh`, a sandbox, a few seconds). None needs a race; a checkout one commit behind is enough.
  1. A delivery checks the slices of the caller's checkout and writes onto the plan that the default branch holds. A slice added on the default branch since the last pull is delivered unmerged.
  2. `needs-design` decides on the checkout and replays its write. An Approved or a Delivered plan on the default branch goes back to Design.
  3. The same replay puts the placeholder over a Spec section that was written on the default branch since.
- **Checked on real git** (`bash docs/domain/model/claim-push.sh`): the claim in `skills/plot-implement/SKILL.md` pushes a branch with no commit of its own, and two sessions both get exit 0. `Refs.claimBranch` is the exclusive form and has no caller. It answers `won` over a branch that exists with no commit of its own.
- **By reading**: a `release-finish` that dies after its push does not tell the tracker when run again; a sprint transition that dies after it moved the file is refused when run again.
- **Limits, not slips**: on Bitbucket the merge is not tied to the checked head; a hold written during a merge run does not stop that run.

## Design

### Approach

- **`[decision-seed-lands-with-the-plan]` The model folder lands with this plan's pull request.** `docs/domain/model/` is documentation and scripts: four `.tla` files, `cfg.tsv` with the 40 rows, the stored TLC outputs, and four shell scripts. It changes no code. The TLC jar is not in git; `tools/PIN.md` pins it by checksum. Nothing in CI runs it.
- **`[decision-book-on-the-text-written-onto]` One rule for the three reproduced bugs: a booking decides on the text it writes onto.** `approve` already does this for its state (`packages/board/src/server/entry/approve.ts:662`, `:680`). The delivery repeats its slice check on the plan found at each cut of the booking branch. `needs-design` decides again on that plan: only a Draft plan moves, and the placeholder goes only into an empty Spec. The model's target is this rule (`DeliverCheck = "booking"`, `DesignWrite = "redecide"`), and `booking-target` passes with it. The rule holds for every command that books a write onto the default branch, not only these two: it is stated in `CLAUDE.md` beside the layering rule, and a gate holds it. The gate is a contract test that lists every caller of `commitAndPush` with its stale-checkout scenario test, or with the ticket that owns its fix, and fails on a caller the list does not name, so a new booking command cannot arrive without the question being asked.
- **`[decision-test-is-the-scenario]` Each fix slice turns its sandbox scenario into a contract test.** `repro-booking.sh` holds the scenarios and their controls. After a fix the stale-checkout case refuses and the control still passes.
- **`[decision-model-follows-the-code]` A slice that changes a modelled protocol updates the model in the same pull request.** The `…-today-…` row of the fixed finding is removed or turned into a `…-rule-…` row, `cites.tsv` gets the new lines, and `cite.sh` passes.
- **`[decision-claim-commit]` The skill claims with a commit.** The skill's code block changes to an empty commit with a nonce on top of the default branch, which is what `Refs.claimBranch` builds. `Refs.claimBranch` answers `lost` for a branch that exists, with or without a commit of its own. The claim is step 4 of the 30-minute path that the 3.2.0 sprint measures on 2026-12-21, so this slice waits for that measurement: the measured run walks the path as 3.1.0 ships it, and the path test (`infra/the-30-minute-path-is-tested`) then covers the new claim, a second claim on the same branch included, which the skill refuses.
- **`[decision-split-crash-and-hold]` The crash rerun and the hold docs are a second plan.** `release-finish` and the sprint state command after a crash, and the sentence on what a hold promises, do not touch the single-agent path the 3.2.0 sprint serves. They move to the Draft plan `a-rerun-finishes-what-a-crash-left`, outside the sprint; this plan keeps the reproduced bugs, the claim and the audit.

### Kept behaviour

- A delivery from a current checkout delivers a plan whose slices merged and refuses one with an unmerged slice — `packages/board/src/server/entry/deliver.ts`, `deliverabilityOf`; the `F1 control` scenario of `repro-booking.sh`.
- A delivery refuses when the host gave no answer for a slice — `packages/board/src/server/controllers/deliverability.ts:359`.
- `needs-design` from a current checkout moves a Draft plan to Design, writes the Spec placeholder into a plan with no Spec, and refuses an Approved or Delivered plan — `packages/board/src/server/entry/needs-design.ts`; the `F2 control` and `F10 control` scenarios.
- `approve` re-runs its transition on the text it writes onto — `packages/board/src/server/entry/approve.ts:662`.
- The push ladder refuses a push that is not a fast-forward and retries up to its bound — `packages/board/src/server/entry/ladder.ts:82`.
- `Refs.claimBranch` answers `lost` for a second claim over a claim — `packages/domain/src/adapters/refs/refs-remote-git.ts:65`; lines 5 and 6 of `claim-push.sh`.
- `release-finish` answers `already-released` and books nothing twice — `packages/board/src/server/entry/release-finish.ts:461`.
- The sprint state command refuses a transition the sprint rules do not allow — `packages/domain/src/transitions/sprint.ts`.

### Open Questions

- [x] `[question-type-and-shape]` Answered 2026-12-19 by jwloka: split, see `[decision-split-crash-and-hold]`. Type and Shape were written without a person asked. The plan mixes bug fixes, a skill change and docs; `bug` and `I` are the author's proposal. Would this be clearer as two plans: the three reproduced bugs, and the rest?
- [ ] `[question-slice-order]` The heading order makes the slices serial. Only the audit depends on the two fixes before it. Do the claim, the rerun and the docs slice get `waits:` annotations or a different order, so they are eligible at once?
- [ ] `[question-cite-gate]` Does `docs/domain/model/cite.sh` join the `scripts/check-*.sh` gates? It reads 46 cited lines and fails when one moved. It needs no jar. It would fail on any change to a cited line, which is its purpose and also its cost.
- [ ] `[question-host-side-hold]` Is a hold that the host enforces (a required commit status) worth having? The model shows that no rule that reads a record and then calls the host can promise "no merge while held".
- [x] `[question-approve-readings]` Answered 2026-12-20 by reading, not run: verified, a fourth case of the same shape, issue #4327. `approve` re-judges the phase on the cut's text (`packages/board/src/server/entry/approve.ts:662`) and keeps the shape (`:668`), the reviewer (`:1353`-`:1355`) and the unattended refusal (`:1296`) of the checkout. The sequence: a Draft plan with `Review: pr` and a merged plan PR is pulled into clone A; `needs-design` moves it to Design on the default branch; an approve from clone A under `PLOT_UNATTENDED=1` reads the arm `pr` (`packages/domain/src/rules/approval-arm.ts:108`) and skips the refusal; the booking re-runs `approve` on the Design text, where the arm is `person` (`:109`) and `packages/domain/src/transitions/plan.ts:353` asks only for a declared handle. With a declared handle in `PLOT_APPROVE_WHO` or `user.name` and no spike, the Design plan reads Approved, booked unattended. Row 1 of the caller table in `## Notes`.
- [ ] `[question-fleet-round]` The claim take-up, the merge gate against a moving default branch and the holds of the fleet left this repository with `public-plot-narrows-to-planning`. They are the richest ground for a second round of models, where that code lives.

## Slices

### The delivery checks the plan it books

- `bug/the-delivery-checks-the-plan-it-books` — the delivery repeats its slice check on the plan found at each cut of the booking branch; `F1 stale clone` becomes a contract test that refuses <!-- builds: a slice re-check inside the booking of entry/deliver.ts --> → #4324

### Needs-design decides on what it books

- `bug/needs-design-decides-on-what-it-books` — `needs-design` re-runs its decision on the plan found at each cut: only Draft moves, and a written Spec stays; the `F2` and `F10` stale scenarios become contract tests that refuse or keep <!-- builds: a re-decision inside the booking of entry/needs-design.ts --> → #4326

### The other bookings are read

- `bug/the-other-bookings-are-read` — reads every caller of `commitAndPush` against `[decision-book-on-the-text-written-onto]`, and `approve`'s readings beyond the phase; fixes none of them: each caller of the same shape becomes a ticket labelled `ai-generated`; states the rule in `CLAUDE.md`; adds the gate that lists every caller with its scenario test or its ticket <!-- builds: the caller table in this plan's Notes, the rule in CLAUDE.md, the commitAndPush caller gate --> <!-- tests: fails first. The gate fails on a fixture caller of commitAndPush that the list does not name; the real callers pass --> → #4331

### The skill's claim excludes

- `bug/the-skills-claim-excludes` — the implement skill claims with an empty commit and a nonce, its sentence about rejection becomes true, and `Refs.claimBranch` answers `lost` for a branch that exists <!-- builds: the claim code block of skills/plot-implement/SKILL.md --> <!-- waits: docs/the-30-minute-path-is-measured --> → #4364

## Notes

- The study, its independent review and what became of each review point: [`docs/domain/model/README.md`](../domain/model/README.md), section "The independent review".
- This plan's pull request carries the plan and the model folder. It carries no fix.
- Line numbers in this plan are those of `76bd0003b`; `docs/domain/model/cite.sh` checks the cited lines against the checkout it runs in.

### The commitAndPush callers

One row per call of `commitAndPush` outside `ladder.ts`, read against `[decision-book-on-the-text-written-onto]`. Line numbers in this table are those of `34acea998`, not `76bd0003b`. `test/reconcile/booking-callers.test.ts` holds the same list and fails on a call it does not name. All files are under `packages/board/src/server/entry/`.

| Call | Noun | Read on the checkout | Decided on each cut | Verdict | Scenario or ticket |
|---|---|---|---|---|---|
| `approve.ts:1619` | `approval` | the phase (`:1029`), the shape (`:1225`), the arm (`:1233`), the unattended refusal (`:1296`), the reviewer (`:1353`-`:1355`), the spike readings (`:1248`) | the phase and the review channel: `approve(scratchPlan, …)` at `:662`, with the checkout's shape (`:668`) and reviewer | same shape | #4327 |
| `deliver.ts:581` | `delivery` | the slices, as the early refusal | the slices and the phase: `bookDelivery` asks whether the slices of the cut's text merged, on every cut | holds | `test/reconcile/deliver-checks-the-booked-plan.test.ts` |
| `deliver.ts:1052` | `release` | the PR rows from the checkout's `→ #` annotations (`:906`-`:919`) and the tag they resolve (`:984`, `:993`) | the phase only: `release(scratchPlan, …)` at `:834`; `reapply` (`:1044`) reuses the checkout's tag | same shape | #4328 |
| `needs-design.ts:532` | `design move` | the decision, as the early refusal | the decision and the Spec reading: `planNeedsDesign` on the cut's text | holds | `test/reconcile/needs-design-decides-on-the-booked-plan.test.ts` |
| `record-pr.ts:200` | `PR record` | the plan's home branch (`planHome`) | the annotation: `annotateSlicePr` in `reapply` | holds | #4329 (owns the scenario test) |
| `release-finish.ts:469` | `release` | release facts: the tag, the merge commit, the shipped changesets | every plan and the sprint: `book(wt)` on each cut | holds | #4329 (owns the scenario test) |
| `story-status-move.ts:208` | `story status` | nothing that decides | the move: `setStoryStatus` on the fetched default branch and again in `reapply` | holds | #4329 (owns the scenario test) |
| `supersession.ts:421` | `supersession` | the successor's existence (`successorElsewhere`, which accepts the checkout or the default branch by design) | the state move: `supersede` on the cut's text in `bookSupersession` | holds | #4329 (owns the scenario test) |

Two routes push a booking outside `commitAndPush`, and the gate does not read them: `state-cut.ts:93` (`plot-state-cut.mjs --land`, cut with `cutBooking` at `:133`) and `state-sync.ts:174`, both through `pushUnderLock`. The nouns `verification`, `brief booking` and `admission` in the `commitAndPush` signature have no caller under `packages/*/src`.
