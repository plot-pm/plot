## Implementation brief — every-booking-decides-on-the-booked-plan (slice: An approval decides on the booked plan)

- **Plan (canonical):** `docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md` on main
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4385 merged
- **Branch:** `bug/approve-decides-on-the-booked-plan` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

This slice goes first. `bug/release-resolves-its-tag-on-the-booked-plan` and `bug/the-other-bookings-are-tested-from-a-stale-checkout` wait for it to merge.

### What to build

The observed failure (#4327): a clone that is behind the default branch reads a plan as Draft with `Review: pr`. Another person moves the plan to Design on the default branch. Under `PLOT_UNATTENDED=1`, with `PLOT_APPROVE_WHO` set to a declared handle, `plot-approve.mjs` from the stale clone merges the plan PR and books the Design plan as Approved, channel `plan-PR #N merged`. That breaks `[decision-fleet-writes-design-specs]`: a person approves a Design plan.

The cause, verified on `origin/main` at `fe7639126`: the entry decides the arm, the shape reading, the unattended refusal and `who` once, on the checkout (`packages/board/src/server/entry/approve.ts:1146` phase, `:1342` shape, `:1350` `person`, `:1413` unattended refusal, `:1470`-`:1472` `who`). The booking's `reapply` (`:1743`) calls `applyLocalWrites` (`:652`), which re-runs the domain's `approve` on the cut's text (`:662`) but with the checkout's `shape` (`:668`) and the checkout's `who`. On the cut, `approvalArm` (`packages/domain/src/rules/approval-arm.ts:103`-`:110`) answers `person` for the Design plan, and `approve` (`packages/domain/src/transitions/plan.ts:301`, person check at `:348`-`:359`) asks only that `who` is a declared handle. `PLOT_APPROVE_WHO` satisfies that, so the booking lands.

Build three things:

1. **Domain.** Add an `arm` field to `ApproveInput` (`plan.ts:206`): the arm the caller's checkout read. `approve` re-derives the arm from the plan it is given and `input.shape`, and refuses `arm-moved` where the two differ. The detail names both arms. A plan that reads Approved skips the comparison.
2. **Pre-merge reading in the entry.** After the fetch and before the plan-PR merge (`approve.ts:1548`-`:1580`, `writeApprovalStatus` at `:1565`), read the plan text and the shape on `origin/<default>`, derive the arm with `approvalArm`, and refuse `arm-moved` where it differs from the checkout's arm. The refusal tells the caller to pull and re-run, and merges no PR.
3. **Readings on the cut.** `applyLocalWrites` takes the shape reading again on the cut's text, receives the unattended flag as a value in `WriteRequest`, refuses an unattended caller where the cut's arm is `person`, and passes the checkout's arm to `approve`. The dry-run twin `previewLocalWrites` (`:789`, `approve` call at `:797`) passes the same `arm`.

Then replace `ticket: 4327` in the `approve.ts` `'approval'` row of `CALLERS` (`test/reconcile/booking-callers.test.ts`) with `scenario: 'test/reconcile/approve-decides-on-the-booked-plan.test.ts'`.

The plan is canonical. Where this brief and the plan differ, the plan wins.

### Settled decisions — do not re-derive them

**Refuse on an arm move. Do not follow the cut's arm (`[question-arm-refuse-or-follow]`, answered 2026-12-21).** The obvious alternative: let the booking follow the cut's arm wherever it can, that is, where `who` names a declared handle and the caller is attended. Following the cut's arm turns a plan-PR approval into a person's approval that no person chose on this text. `PLOT_APPROVE_WHO` is a fallback identity for the `pr` arm, not a reviewer, and the current code accepts it as one on the cut. So `arm-moved` refuses, names both arms, and books nothing.

**Read the arm before the merge as well as on the cut (`[decision-arm-before-merge]`).** The obvious alternative: check only in `reapply`, where every other booking re-decides. On the `pr` arm the merge is the approval, and it is irreversible. It runs before `bookApproval` cuts anything (`:1620` → `cutBooking` at `:1733`). A check that runs only on the cut leaves a merged plan PR and an unbooked plan. The pre-merge reading keeps the common case (the move landed before the run started) fully unwritten. The cut check stays, because a move can land between the pre-merge reading and the cut. That leftover window, a merged PR with an unbooked plan, is accepted. A re-run reads the moved arm before any merge.

**The comparison lives in the domain (`[decision-domain-decides]`).** The obvious alternative: compare the arms in `applyLocalWrites`, which already holds both values. The layering rule puts every decision in `packages/domain/src/`, and the domain's unit tests can then assert `arm-moved` without a sandbox. The entry reads values and passes them. New code uses arrow functions with factual TSDoc ("The Domain Package" in `CLAUDE.md`).

**An Approved plan is not an arm move (`[decision-approved-cut-is-idempotent]`).** `approveShapeOf` returns `{ gates: 'off' }` for any phase but Draft or Design (`approve.ts:409`), so `approvalArm` answers `pr` for an Approved `Review: pr` plan, while the stale checkout's Design read `person`. A naive comparison refuses a retry after a concurrent approval landed. Skip the comparison where the plan reads Approved, on the pre-merge reading and on the cut. Key the skip on `plan.phase === 'approved'`, not on `alreadyRecorded`: `alreadyRecorded` (`plan.ts:395`) is false for an Approved plan with an empty record, which is the repair case and must not refuse either.

**Take the shape again on the cut (`[decision-shape-on-the-cut]`).** The obvious alternative: keep the checkout's `request.shape`, which `WriteRequest` already carries with the comment "the transition re-judges the arm with it". A juror file or a `Shape:` line added on the default branch can change the arm, and the plan names that case as a test. A failed read refuses (absent is not false, as `approveShapeOf` already throws). The exception is `bookHere` (`approve.ts:1601`-`:1603`, `Impl: same branch` or an in-session homeless plan): the checkout is the text written onto, so the shape reading stays on the checkout's `HEAD`.

**Pass the unattended flag as a value (`[decision-unattended-on-the-cut]`).** The entry reads `PLOT_UNATTENDED` once and puts a boolean into `WriteRequest`, because `process.env` is not the domain's to read. Where the cut's arm is `person` and the caller is unattended, the booking refuses with the same sentence as the checkout refusal at `:1413`-`:1425`. Today `arm-moved` already covers this case. The separate check keeps the refusal if a future change lets the arms agree. Factor the sentence builder into one arrow helper so the two sites cannot drift.

**Spike readings follow the cut's phase (`[decision-spike-readings-on-the-cut]`).** Where the cut reads Design and the checkout read Draft, the request has no `confirm` readings, and `approve` refuses `arm-moved` before it would need them. Where both read Design, `confirmReadingsOf` (`approve.ts:457`, `:470`) already reads the default branch's copy. Add no new spike reading.

**Carried-over invariants.** Absent is not false: a plan file absent from `origin/<default>` is not a Draft, and an unreadable ref is not absent. Read the exit code (`PortResult.ok`), not emptiness. The plan-PR merge stays pinned to the head the approval read (`--match-head`). The dry run writes nothing and reports what the real run would do.

### Done when

The plan's Done-when items for this slice (the `<!-- tests: -->` comment on the slice line) are the specification. The assertions below are the ones a naive implementation passes without, with what each catches:

- **Stale-checkout scenario test, `test/reconcile/approve-decides-on-the-booked-plan.test.ts`.** Use the form of `test/reconcile/needs-design-decides-on-the-booked-plan.test.ts`: a bare origin, a clone A that is not pulled, a clone B that moves origin, the shipped bundle run from clone A, and a fake `gh` on `PATH` (`approve-sandbox.ts` and `approve-takes-effect.test.ts` show the host stub for approve). Cases:
  - Merged plan PR. Clone B moves the plan to Design on origin. `plot-approve.mjs` from A, under `PLOT_UNATTENDED=1` with `PLOT_APPROVE_WHO` set to a declared handle, refuses `arm-moved`, names both arms, and origin's plan still reads Design. This is the #4327 sequence. It fails before the change because origin reads Approved.
  - Plan PR still OPEN. The run refuses before the merge, and the fake host records no `pr-merge`. This catches an implementation that only checks in `reapply`.
  - Clone B approves the plan on origin while A reads Design. A answers "already recorded" and does not refuse `arm-moved`. This catches a comparison that ignores `[decision-approved-cut-is-idempotent]`.
  - No move on origin. A approves. This catches an over-eager refusal.
  - Clone B adds a juror file on origin that makes the shape disagree. The run refuses `arm-moved`. This catches a cut that reuses the checkout's `request.shape`.
  - A dry run from the stale clone writes nothing to origin.
- **Domain unit tests in `packages/domain/test/`** (`transitions.test.ts` holds the `approve` cases):
  - Input arm `pr` with a Design `Review: pr` plan refuses `arm-moved`.
  - Agreeing arms book.
  - Input arm `person` with an Approved plan answers already recorded.
  - Add a case where `who` is empty and the arms differ. `arm-moved` must outrank `review-human`, so place the comparison before the review-channel switch at `plan.ts:342`.
- **`CALLERS`** names the scenario test for the `approve.ts` `'approval'` row and no ticket.

Plus: no generated bundle in the PR diff (`scripts/check-no-bundle-diff.sh`), and a changeset per `CLAUDE.md` Versioning, because shipped code changes (description first, `plan:` line and `bumps:` block last). Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. CI suites run in CI. `scripts/check-shell-lines.sh` refuses shell growth under `skills/`, and growth is paid in the same change. This slice needs no shell change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`). Never edit the plan by hand. Push the first real commit as soon as it exists.

`docs/domain/model/cites.tsv` rows 16 and 17 pin `approve.ts:662` and `:680`. `bash docs/domain/model/cite.sh` checks them. No CI gate runs that script. If the change moves those lines, update the two rows in this PR.

### Scope guard

This branch owns:

- `packages/domain/src/transitions/plan.ts`: `ApproveInput.arm`, the `arm-moved` refusal and the TSDoc for both.
- `packages/board/src/server/entry/approve.ts`: the pre-merge reading, `WriteRequest`, `applyLocalWrites`, `previewLocalWrites`, `bookApproval`'s `reapply`, and the shared unattended sentence.
- The new domain unit cases in `packages/domain/test/`.
- `test/reconcile/approve-decides-on-the-booked-plan.test.ts`.
- The `approval` row of `CALLERS` in `test/reconcile/booking-callers.test.ts`.
- A changeset.

Shared files:

- `test/reconcile/booking-callers.test.ts` is shared with this plan's two later slices only. They edit adjacent rows, so expect a trivial conflict there.
- Among the other W52 branches, `bug/controllers-read-no-email` changes `mergeIn` in `packages/domain/src/adapters/trees/trees-git.ts:743`. `commitAndPush` in `ladder.ts` calls `mergeIn`, and so does this slice's booking. This slice edits neither file, so the two changes do not conflict.
- `bug/the-deny-rules-match-a-script-call` names `plot-approve.sh` only as a string in a deny-rule test.
- `bug/a-merged-release-reads-released`, `bug/a-blind-scan-names-its-error`, `bug/local-checks-read-the-definition-of-done` and `bug/a-lost-localhost-passkey-can-be-replaced` touch none of this slice's files.

Gaps the plan did not anticipate. Report each in the PR rather than improvising past it:

- **Two more callers of the domain `approve`.** `approvable` (`plan.ts:265`-`:266`) and the stdin transition entry `packages/board/src/server/entry/transition.ts:174` both call `approve` with `shape: { gates: 'off' }`. If `arm` is required, and it should be so that a forgotten caller fails to compile instead of silently skipping the check, both must pass `approvalArm(plan, { gates: 'off' })`. That makes the comparison a no-op for them. Name this in the PR.
- **The pre-merge reading where the default branch does not hold the plan.** For a new plan whose PR is OPEN, `origin/<default>` has no plan file, and the merge lands the PR head's copy. The head pin, and `checkout-copy-differs` (`packages/domain/src/workflows/approve.ts:470`), already guard that copy. Treat "file absent on `origin/<default>`" as "nothing to compare" and let the cut check decide after the merge. Treat a failed read as a refusal. The OPEN-PR scenario case must therefore build a fixture where `origin/<default>` already holds the plan and an `idea/<slug>` PR that changes it is OPEN. With the plan only on the PR head, a move on the head refuses as `checkout-copy-differs` today, so that case would not fail before the change. If neither fixture reproduces "fails before: the PR is merged", stop and report it.
- **The shape reading on the cut must not use the literal ref `HEAD`.** `approveShapeOf` reads through `ctx.refs`, which runs in `ctx.repoRoot`, so `HEAD` there is the caller's checkout. Read at the booking branch (`plot/approve-<slug>`) or at the booking worktree's resolved commit, taken inside each `reapply`, because a retry resets the branch (`ladder.ts:525`).
- **Place the pre-merge reading before the `if (args.dryRun)` branch (`approve.ts:1514`).** The dry run must then refuse `arm-moved` as the real run does. `previewLocalWrites` with `lands` true reads the checkout's copy and would not see the move.
