# Every booking decides on the booked plan

> `approve` takes its arm, its unattended refusal, its shape and its reviewer from the caller's checkout, and a release resolves its tag from the checkout's `→ #` annotations, so a checkout that is behind the default branch books a Design plan as Approved by an unattended caller, or a plan as released in a tag that does not hold its last slice; both bookings re-derive those readings from the text of each cut, and the four callers that already hold the rule get the stale-checkout scenario test that `test/reconcile/booking-callers.test.ts` asks for.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #4327, #4328, #4329
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches

## Changelog

- An approval re-derives the approval arm, the shape reading, the unattended refusal and the reviewer from the plan text on each cut of the booking branch. A Draft plan that moved to Design on the default branch after the checkout was pulled is no longer approved through the plan-PR channel by an unattended caller: the approval refuses and names the move.
- A release resolves its tag from the `→ #` annotations of the plan text on each cut. A plan that was rejected, given a new slice and delivered again on the default branch is no longer booked as released in a tag that does not contain the new slice.
- The PR record, the release finish, the story status move and the supersession each have a stale-checkout scenario test, and `test/reconcile/booking-callers.test.ts` names a scenario test for all eight `commitAndPush` callers and no issue.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's Approve and Release buttons run the same entries and show the new refusals by their detail text. -->

## Motivation

`CLAUDE.md` section "A Booking Decides On The Text It Writes Onto" states the rule: `commitAndPush` (`packages/board/src/server/entry/ladder.ts`) cuts the booking branch from `origin/<default>` and calls `reapply` on every cut, so every reading that decides the write must be taken again from the cut's text. `docs/plans/2026-12-19-adopt-formal-models.md` built the caller table in its `## Notes`, and `test/reconcile/booking-callers.test.ts` holds the list: two callers hold a scenario test (`deliver.ts` `delivery`, `needs-design.ts` `design move`), and six name an issue. This plan owns all six.

Verified on `origin/main` at `f7fb68d3b` on 2026-12-21. No commit since 2026-12-10 changes the cited readings; the last change to `approve.ts` is `268b240e6` (the dry run reports what the real run would write), and the last change to the release arm of `deliver.ts` is older than the issues. Line numbers moved and are corrected below.

- **#4327 holds: `approve` decides on the checkout.** `packages/board/src/server/entry/approve.ts:1146` reads the phase from the checkout (`let phase = plan?.phase ?? ''`). `:1342` takes the shape (`approveShapeOf`, defined at `:402`). `:1350` computes `person` from that phase, review and shape through `approvalArm`. `:1413` refuses an unattended caller only where `person` is true. `:1470`-`:1472` takes `who` from `args.who`, `PLOT_APPROVE_WHO` or `user.name` where `person` is false. `:1365`-`:1367` takes the spike confirmation readings only where the checkout's phase is `design`. The booking's `reapply` (`:1743`) calls `applyLocalWrites` (`:652`), which re-runs `approve(scratchPlan, …)` on the cut's text (`:662`) with `shape: request.shape` (`:668`) and the checkout's `who`; `:1752` is the `commitAndPush` call, and the unattended refusal does not run again. On the cut's text `approvalArm` (`packages/domain/src/rules/approval-arm.ts:103`-`:110`) answers `pr` for a Draft and `person` for a Design plan with `Review: pr`, `none` or empty, and `approve` (`packages/domain/src/transitions/plan.ts:301`) asks only that `who` is a declared handle. The sequence in #4327 therefore books a Design plan as Approved, channel `plan-PR #N merged`, by an unattended caller, which breaks `[decision-fleet-writes-design-specs]`.
- **#4328 holds: the release tag comes from the checkout.** `runRelease` in `packages/board/src/server/entry/deliver.ts` reads the checkout's plan text (`:905`-`:906`), builds the PR rows from its `→ #` annotations through `branchClaims` (`:913`-`:919`), resolves the tag with `releaseTag` (`:984`, `packages/domain/src/rules/release-tag.ts:137`) and keeps `resolved.tag` (`:993`). `bookRelease` (`:823`) re-runs `release(scratchPlan, …)` on the cut's text (`:834`) with `booking.tag`, and `reapply` (`:1044`) reuses that booking on every cut; `:1052` is the `commitAndPush` call. `release` (`plan.ts:910`) checks the phase and does not check the version against the PRs the cut's text names.
- **#4329 holds: four callers hold the rule by reading only.** `record-pr.ts:195` (`reapply` runs `annotate` on the cut), `release-finish.ts:469` (`book(wt)` decides on each cut), `story-status-move.ts:198` (`reapply` runs `setStoryStatus` on the cut) and `supersession.ts:416` (`reapply` runs `bookSupersession` on the cut) each re-decide in `reapply`. No test runs any of them from a clone that is behind. `test/reconcile/stale-booking-callers.test.ts` covers the leftover booking worktree of `docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md`, not a stale checkout.

No open plan and no open plan PR covers the three issues (`docs/plans/active/` on `origin/main` holds `one-person-one-agent-path.md` only; the open `Plan:` PRs are #4383, #4322 and #3994).

## Design

### Approach

- **`[decision-arm-on-the-cut]` The approval decides its arm on the cut's text.** The domain's `approve` input gains the arm the caller's checkout read, and `approve` re-derives the arm with `approvalArm` from the plan it is given and the shape the booking read on the cut. Where the two arms differ, `approve` refuses with a new reason `arm-moved`, whose detail names both arms and tells the caller to pull and re-run. The checkout's arm stays an early refusal and nothing more. A refusal is the smallest safe answer: a caller who authorised a plan-PR approval has not authorised a person's approval, and the reviewer it named is not checked for the person arm.
- **`[decision-shape-on-the-cut]` The shape reading is taken again on the cut.** `applyLocalWrites` calls `approveShapeOf` with `ref` set to the booking worktree's `HEAD` and the cut's plan file, so a juror file or a `Shape:` line that changed on the default branch decides the arm on the cut. A failed read refuses, as it does on the checkout.
- **`[decision-unattended-on-the-cut]` The unattended refusal runs on each cut.** The entry reads `PLOT_UNATTENDED` once and passes it into the write request as a value, because `process.env` is not the domain's to read. Where the cut's arm is `person` and the caller is unattended, the booking refuses with the same sentence the checkout refusal prints. Under `[decision-arm-on-the-cut]` this case already refuses as `arm-moved` where the checkout's arm was `pr`; the separate check keeps the refusal where a future change lets the arms agree.
- **`[decision-spike-readings-on-the-cut]` The spike confirmation readings follow the cut's phase.** Where the cut reads Design and the checkout read Draft, the booking has no `confirm` readings, and `approve` refuses as `arm-moved` before it needs them. Where both read Design, the readings already come from the default branch's copy (`confirmReadingsOf`, `approve.ts:470`).
- **`[decision-tag-on-the-cut]` A release resolves its tag on each cut.** The PR rows, the `releasePr` outcome and the `releaseTag` resolution move from `runRelease` into a step that `bookRelease` runs on the cut's text, the first cut and every retry. `runRelease` keeps its checkout reading as an early refusal. The cut's resolution must equal the tag the caller named (`args.releaseVersion`); where `releaseTag` refuses on the cut's PR rows, the booking refuses with its detail and writes nothing. The host and refs reads (`prState`, `tagsContaining`, `carriedRelease`) run inside `reapply`, through the same ports.
- **`[decision-scenario-tests]` Each caller gets one scenario test in the form of `test/reconcile/needs-design-decides-on-the-booked-plan.test.ts`.** A bare origin, a clone A that is not pulled, a clone B that moves the subject on origin, and the shipped bundle run from clone A. Each test asserts that the booking refuses or writes what the cut's text calls for. Each slice replaces the issue number of its rows in `CALLERS` with the test path, so the list names no issue once the three slices merge.
- **`[decision-domain-decides]` The comparison of the arms and the tag lives in the domain.** `approve` and a release-tag check in `packages/domain/src/` decide; the entries in `packages/board/src/server/entry/` read the values and pass them. New code is arrow functions with factual TSDoc, per "The Domain Package".

### Open Questions

- [ ] `[question-arm-refuse-or-follow]` Does `arm-moved` refuse, or does the booking follow the cut's arm where it can (a named `--who` that is a declared handle, an attended caller)? Recommendation: refuse. Following the cut's arm turns a plan-PR approval into a person's approval that no person chose on this text.
- [ ] `[question-release-tag-differs]` Where the cut's PR rows resolve a tag other than the one the caller named, does the release refuse, or book the cut's tag? Recommendation: refuse and name both tags; the caller named a version, and a different version is a different release.
- [ ] `[question-release-finish-scope]` `release-finish.ts` takes its release facts (the tag, the merge commit, the shipped changesets) from the caller's reading by design, and decides every plan and the sprint on each cut. Does its scenario test cover a plan rejected on the default branch after the checkout read it, or only a plan delivered there? Recommendation: both, as two cases of one test file.
- [ ] `[question-supersession-successor]` `successorElsewhere` accepts a successor found on the checkout or on the default branch by design. Does the supersession scenario test assert that a successor present only in the stale checkout still books? Recommendation: yes, and the test names the decision it holds.

## Slices

### An approval decides on the booked plan

- `bug/approve-decides-on-the-booked-plan` — `approve` re-derives the arm, the shape reading, the unattended refusal and the reviewer check from the cut's text, and refuses `arm-moved` where the cut's arm differs from the checkout's (#4327) <!-- builds: an `arm` field on ApproveInput and the `arm-moved` refusal in packages/domain/src/transitions/plan.ts; the shape reading on the cut and the unattended value in the write request in packages/board/src/server/entry/approve.ts (applyLocalWrites, WriteRequest, the dry-run twin at :797); the CALLERS row for approve.ts 'approval' names the new scenario test --> <!-- tests: tests that fail before the change. packages/domain/test: approve refuses arm-moved where the input arm is pr and the plan reads Design with Review: pr; approve books where both arms agree (fails before: the input field is missing). test/reconcile/approve-decides-on-the-booked-plan.test.ts: a stale clone A holds a Draft plan with Review: pr and a merged plan PR, clone B moves it to Design on origin, and plot-approve.mjs from clone A under PLOT_UNATTENDED=1 with PLOT_APPROVE_WHO set to a declared handle refuses and leaves origin's plan at Design (fails before: origin reads Approved); the same clone with no move on origin approves; a juror file added on origin that makes the shape disagree refuses the same way; a dry run from the stale clone writes nothing to origin -->

### A release resolves its tag on the booked plan

- `bug/release-resolves-its-tag-on-the-booked-plan` — `bookRelease` resolves the tag from the `→ #` annotations of each cut's text and refuses where it does not equal the named version (#4328) <!-- builds: the PR-row reading and the releaseTag resolution moved into a step bookRelease runs on the cut in packages/board/src/server/entry/deliver.ts; a tag check in packages/domain/src/rules/release-tag.ts; the CALLERS row for deliver.ts 'release' names the new scenario test --> <!-- tests: tests that fail before the change. packages/domain/test: the tag check refuses where the cut's rows resolve another tag than the named one and agrees where they match. test/reconcile/release-resolves-its-tag-on-the-booked-plan.test.ts: a stale clone A holds a Delivered plan whose one slice reads → #10, merged before v1.0; clone B rejects it, adds a slice → #12 merged after v1.0, and delivers it again on origin; plot-deliver.mjs --release v1.0 from clone A refuses and leaves origin's plan at Delivered (fails before: origin reads Released, v1.0); the same clone with no change on origin releases in v1.0; a fake gh on PATH answers prState -->

### The other bookings are tested from a stale checkout

- `bug/the-other-bookings-are-tested-from-a-stale-checkout` — one stale-checkout scenario test each for the PR record, the release finish, the story status move and the supersession, and their CALLERS rows name the tests (#4329) <!-- builds: four test files under test/reconcile/ and the four CALLERS rows in test/reconcile/booking-callers.test.ts; no source change unless a test fails, in which case the slice stops and the failure becomes its own issue --> <!-- tests: test/reconcile/record-pr-decides-on-the-booked-plan.test.ts: clone B adds a slice line on origin, and plot-record-pr from stale clone A annotates the slice on origin's text and keeps clone B's line. test/reconcile/release-finish-decides-on-the-booked-plan.test.ts: clone B rejects a sprint plan on origin, and release-finish from clone A does not book it as Released. test/reconcile/story-status-decides-on-the-booked-story.test.ts: clone B moves the story's status on origin, and plot-story-status.mjs from clone A writes onto origin's text and refuses a move the domain refuses from that status. test/reconcile/supersession-decides-on-the-booked-plan.test.ts: clone B approves and delivers the plan on origin, and plot-supersede.mjs from clone A refuses the Delivered plan; a successor present only in clone A still books. Each test fails if its reapply reads the checkout instead of the cut -->

## Notes

Created on 2026-12-21 from issues #4327, #4328 and #4329, which share one rule: `[decision-book-on-the-text-written-onto]` in `docs/plans/2026-12-19-adopt-formal-models.md`. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slices are independent. Each touches one `CALLERS` row group in `test/reconcile/booking-callers.test.ts`, so two of them merging close together conflict only on adjacent lines of that list.

**Docs to update:** the `CLAUDE.md` section "A Booking Decides On The Text It Writes Onto" once the list names no issue; the TSDoc of `approve`, `applyLocalWrites`, `bookRelease` and the release-tag check; the caller table in `docs/plans/2026-12-19-adopt-formal-models.md` stays as the dated reading and is not edited.

**Why Should:** #4327 books a Design plan as Approved with no person, which a person reverts with one commit; #4328 records a release in the wrong tag, which misleads a person reading the plan or the changelog. Neither loses work, merges or deletes wrongly, or blocks the fleet, and both need a checkout that is behind and a change on the default branch in between. #4329 adds tests only.

**Proposed MoSCoW tier:** Should.
