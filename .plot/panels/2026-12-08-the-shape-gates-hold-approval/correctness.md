Position: amend

# Correctness juror

## 1. Stated cause and code claims against main

The code claims hold on `95395dfb7`. `approvalArm` is at `packages/domain/src/rules/approval-arm.ts:20` and reads only `phase` and `review`; its TSDoc at `:7` says "never on a record".

`ApproveRefusal` spans `packages/domain/src/workflows/approve.ts:20-43` and holds 23 reasons, none about the shape. `person` is at `approve.ts:344` and `demandPerson` at `:345`.

The four callers exist as cited: `approve.ts:344`, `packages/domain/src/transitions/plan.ts:339`, `packages/board/src/server/approve.ts:328` and `packages/board/src/server/entry/approve.ts:1164`. The unattended refusal is at `entry/approve.ts:1224`.

`isArchivedRound` is at `packages/domain/src/rules/panel.ts:65` and `PANEL_DIRECTORY` at `:32`. `spikeReceiptKey` is at `state-transition.ts:70`. The skill lines `SKILL.md:175`, `:187` and `:236` say what the plan says they say.

One claim needs a correction. The plan writes "each slice's `<!-- shape: X -->` annotation", but step 2 emits the letter per branch line as `waves[].branches[].shape` (step 2 `[decision-shape-field]`). `shapeSliceRefusal` must say whether "first slice" means the first branch of the first wave, and how a heading with two branches counts towards "more than two slices".

## 2. Slices: build, order, tests

Every `waits:` value names a real branch. Step 2 holds `feature/a-plan-names-its-shape-field` and `feature/a-plan-names-its-shape-lens`. Step 1 holds `feature/route-run-log-steps`, `feature/cycle-admits-sprint-tickets`, `feature/fleetd-runs-admission` and `feature/person-run-log-lines`. The order can land: slices 1 to 4 need only step 2, and slice 6 waits on step 1 as well.

The plan does not name the tree that holds the juror letter, and on the main approval path that omission leaks the gate. For a Draft `Review: pr` plan, the entry reads the plan at the PR head (`entry/approve.ts:1091-1093`, `readSha`) because the plan is not in the default-branch checkout (`:962-970`). The juror file `.plot/panels/<slug>/shape-*.md` is committed beside the plan on the idea branch. If slice 1 reads the juror file from the checkout, it finds no file. It then answers `unread`, and every pr-channel plan takes the `pr` arm. Slice 1 must read the juror file at the same sha as the plan record. One test must assert that a disputed plan whose juror file exists only at the PR head takes the person arm.

The "one reading, four callers" paragraph promises a test per caller, but slice 1's test list names only the domain workflow and the entry. It names no test for `transitions/plan.ts:339`. It names no test for the board server's agent-arm 409 at `server/approve.ts:328`, whose `readPlanFacts` (`:149`) reads only `phase` and `review` from the checkout.

The person-arm sentences are wrong for the new case. `approve.ts:351`, `plan.ts:344`, `server/approve.ts:331` and `entry/approve.ts:1229` all say "is in the Design phase" for every person arm that is not in-session. A disputed or O Draft plan would refuse with a false cause. Slice 1 and slice 4 must name a third sentence per site, and their tests must assert it rather than "the person-arm sentence".

The design gives two signatures. One paragraph calls the reading "an optional reading" and another calls it "a required parameter … where `Shape gates: on`", and TypeScript cannot make a parameter required depending on config. A required parameter on every call, with callers passing `unread` when the gates are off, is the form the compiler checks at all four sites. The plan must choose that form.

Slice 5 conflicts with step 2. Step 2's lens test asserts that `skills/challenge-the-plan/SKILL.md` "says that nothing acts on the two letters" (step 2 slice `feature/a-plan-names-its-shape-lens`). Slice 5 must change that sentence and that test, and it names neither.

The tests in slices 2, 3 and 4 fail before the change and pass after it as written. The order of the new refusals against `state-wrong`, `slice-unnamed`, the review channel and `confirmRefusal` is not stated. Each slice must name where its refusal sits, so that an H plan with an unnamed branch gives one predictable answer.

## 3. What the change can destroy, hide or stall

The change destroys nothing. Every new outcome is a refusal or a person arm, and with the gates off or the config unread every path behaves as today.

A resolved disagreement stays a disagreement in the admission cycle. The person resolves a dispute by approving. If the person keeps the author's letter, nothing re-runs the juror, so `shapeAgreement` still answers `disagree` after approval. Step 1's fleetd admits only approved plans (step 1 `feature/fleetd-runs-admission`). So the `shape-disagreement` arm of slice 6 fires on exactly the plans a person has already resolved, and it fires on every pass. The approval record (`Approved:` with `--who`) must count as the resolution, or the plan must name why a resolved plan still waits a sprint.

The H arm of the admission cannot fire as defined. Approval refuses a plan whose author letter is H, and fleetd admits only approved plans. A juror H against another author letter reads `disagree`. The plan must say which reading `shape-h-split-first` tests, or remove the arm.

Two unarchived `shape-*.md` files in one round "refuse to read", but the plan names no answer for that case. If the reader returns `unread`, the gate leaks. The case needs a named refusal, or the person arm. The same holds for a juror file whose `Shape:` line does not parse. `plot-panel.mjs check` refuses such a file, but the file still exists on disk.

A juror letter can be stale: the author can edit the plan after the round, and the letter stays. This only keeps a gate closed, never opens one, so it is safe.

## 4. Story goal and decisions

The plan follows `[decision-who-sets-shape]`, `[decision-h-needs-slicing]`, `[decision-h-parts-are-plans]`, `[decision-a-versus-o]` and `[decision-triage-routes]` as the story states them. Opt-in behind `Shape gates` follows CLAUDE.md "Project-Agnostic Design".

An author can choose a letter that avoids every gate except a juror's O. Omitting `Shape` or writing an unparseable token gives `NONE` or `UNKNOWN`. Then:

- `shape-h` reads only the author letter, so it does not fire.
- The slice-letter rules have no plan letter to compare with.
- The disagreement arm reads `unread`.
- The admission arm admits as in step 1.

A plan with no shape round at all reads `unread` the same way, because `approve` does not require the lens to have run. The plan names this as `[question-shape-required]` and keeps `unread` approvable. With that choice the factory admits an unclassified ticket plan with no person, and it sends a classified, person-resolved one to the next sprint. The plan must state this order of outcomes as intended, or close it, before slice 6.

A slice letter O is not an O reading. A V plan whose first slice carries `<!-- shape: O -->` passes `shapeSliceRefusal` and takes no person arm and no examples check. That matches the plan's text, but the story's O evidence is about domain complexity wherever it sits. The plan must say whether a contained O slice owes `Domain expert:` and `### Domain examples`.

## 5. What to add before the slices start

Name the tree for the juror letter: the same sha as the plan record (PR head, checkout or `origin/<main>`). Add a test with the juror file present only at the PR head.

Make the shape reading a required parameter of `approvalArm`. Add tests for `transitions/plan.ts:339` and for `server/approve.ts:328`.

Name the refusal sentences for a disputed and an O person arm at the four sites that now say "Design phase".

Name the answer for two current-round `shape-*` files and for an unparseable juror letter. Neither may be `unread`.

Define how one-sided O, author O with no juror, and H are tested in the admission arm. Decide whether a person's approval ends `shape-disagreement` for admission.

State the order of the new refusals in `approve`, and how `shapeSliceRefusal` treats a plan letter of `NONE` or `UNKNOWN` that has slice letters.

State whether a slice letter O owes the O expert and examples.

Change step 2's "nothing acts on the two letters" sentence and its test in slice 5.
