Position: amend

## 1. Stated cause and code claims

The code claims match the tree at `040be0c52`, which sits on `95395dfb7`. `approvalArm` is at `packages/domain/src/rules/approval-arm.ts:20` and reads only `phase` and `review` (`:20-25`). Its four callers are at `packages/domain/src/workflows/approve.ts:344`, `packages/domain/src/transitions/plan.ts:339`, `packages/board/src/server/approve.ts:328` and `packages/board/src/server/entry/approve.ts:1164`. The unattended refusal is at `entry/approve.ts:1224`. `ApproveRefusal` holds 23 reasons at `approve.ts:20-43`, and none names a shape. `PANEL_DIRECTORY` is at `panel.ts:32` and `isArchivedRound` at `panel.ts:65`. The `Spike approved:` receipt key is at `state-transition.ts:70`.

The evidence claims match the story. Kappa 0.80 over 144 plans, 85% agreement, O 10 of 32 against 12% (p about 0.03 per plan) and I 1 of 37 (p about 0.004) are in "Shape kappa test" (story lines 284-320). The gate condition is the one `[decision-delivery-order]` sets: two agents agree on the letters (story line 108). The story states the condition is met and places the gates in step 3 only because they need step 2's `Shape` field. So the story does not make step 3 wait for the prospective test, and the plan follows it.

The story also limits the evidence: "the data supports the direction, not a large effect", Plot only, retrospective, and H has 4 agreed plans (story lines 310-314). The plan's `[question-shape-hypothesis]` paragraph carries that limit correctly for the O arms and rests the disagreement arm, the H refusal and the slice-letter rules on kappa and on the drafts, which is the split the evidence supports.

One fact the plan does not state and that changes the factory reading: a plan PR is outside the fleet's scope. `fleetScope` answers `plan-pr` for an `idea/` head (`packages/domain/src/rules/fleet-scope.ts:12`, `:125`), and `Plan PRs: required` is set. So in Plot today a person already merges every plan PR, and the person arm for a disputed or O plan adds a named handle, not a new person touch.

## 2. Slices, order and tests

Each slice names a failing-first test, and the `waits:` values match step 2's branch names on `origin/idea/feature-shapes-checks` (`feature/a-plan-names-its-shape-field`, `feature/a-plan-names-its-shape-lens`) and step 1's on `origin/idea/feature-shapes-routes` (`feature/route-run-log-steps`, `feature/cycle-admits-sprint-tickets`, `feature/fleetd-runs-admission`). The order can land: four slices depend only on step 2, and the admission slice depends on step 1.

The first slice claims "a test per caller asserts a disputed plan takes the person arm there", but its test list covers the domain rule, the domain workflow and the board entry, and omits `transitions/plan.ts:339` and `board/src/server/approve.ts:328`. The board server's check at `:328` refuses only with the in-session and Design sentences (`:329-333`), so a disputed plan there needs its own sentence and its own test, as the entry does at `:1224-1230`.

"The reading is a required parameter of the new signature where `Shape gates: on`" cannot be expressed as a type, because the config is a runtime value. The parameter must be required always, with the caller passing `unread` where the gates are off. Otherwise a caller that omits it compiles and leaks the gate, which is the failure the plan names.

## 3. What the change can destroy, hide or stall

Destruction: none. Every outcome is a named refusal or a `next-sprint` route with a reason, and `Shape gates:` absent or not `on` restores today's behaviour. That is recoverable.

Hide, case 1: the gates skip the plans the factory writes. Step 2's `/plot-idea` shape question has an unattended default "that proceeds" with `PLOT-UNASKED` (step-2 plan line 91), so an unattended author can write no `Shape:` line. The plan reads an absent author letter as `unread` and takes today's arm. The H refusal reads only the author's `Shape` field, so a juror H with no author letter is neither refused nor sent to a person. Only the O arm reads either letter. The factory's own plans are exactly the ones most likely to carry no author letter.

Hide, case 2: the admission arm can be inert for the plans it exists for. Step 1's `[decision-fleetd-plans-the-ticket]` has fleetd start the `Idea command` for a same-sprint ticket, and neither step 1 nor this plan runs the blind shape lens on that plan. With no juror file, `shapeAgreement` answers `unread`, and `unread` "keeps step 1's behaviour". The plan must name which step produces the juror letter on a fleetd-written ticket plan, or state that the admission arm acts only where a person ran `/challenge-the-plan`.

Stall: the admission arm overrides a person. Step 1 admits only approved plans (`[decision-fleetd-admits]`). Under this plan an O or disputed plan can only be approved on the person arm. So every O or disputed plan that reaches `admitByCycle` has already been approved by a named person, who confirmed the expert and examples or resolved the dispute, and the arm still sends it to the next sprint. A dispute stays a dispute after the person resolves it, because the newest juror round still holds the other letter. The plan must state whether a person's `Approved:` record satisfies the admission arm for a disputed or O plan, or why the person's resolution does not count inside the sprint.

## 4. Fit with the story's goal and decisions

The approval arms move the factory toward the goal. The rejected alternative "a person always" (story line 112) is avoided: a person is asked only for O and disputed plans. Measured on the kappa sample that is about 32 agreed O plans plus about 22 disagreements of 144, about 37% of plans. Because a person already merges every plan PR, that share costs a handle, not a touch, and approval normally sits before sprint start, outside the "no person between start and review" window. If step 1's `[question-who-approves-the-ticket-plan]` is answered with an unattended approval, this plan is what keeps the riskier 37% with a person. That is the story's intent in point 3 of "Who sets the shape".

The admission arm follows the story's triage table (story lines 329-330): O and disputed go to the next sprint, H is sliced first. A `next-sprint` route is a route, so it counts as routed under `[decision-sprint-reach]`. It moves work out of the sprint rather than adding a person inside it, which is consistent with the goal, subject to the override problem in point 3.

The timing conflicts with the instrument step 2 starts. Step 2 "starts the prospective test of `[question-shape-hypothesis]`" (story line 150), and the measure is the first-pass rate per shape (story line 345). The first slice here sets `Shape gates: on` in Plot's config as soon as step 2's field and lens land, so almost no plan is recorded under ungated conditions. The O examples gate is an intervention meant to lower the O fix rate. If it works, the prospective test reads a smaller O effect, and the plan's own rule ("if step 2's prospective test shows no O effect, those two arms are re-decided") would then remove a gate because it worked. The disagreement, H and slice-letter arms rest on kappa and can go on now. The O arms of approval and admission need either an ungated window of a stated size (for example a number of plans or sprints recorded before the O arms turn on), or a stated measure that compares O plans with and without examples. Without one of these, `[question-shape-hypothesis]` cannot be closed by the test the story names.

The plan follows `[decision-routes-first]`: it waits on step 1 for the admission slice and builds none of steps 1 and 2. It leaves `[decision-who-sets-shape]` point 6 (drift after approval) unowned and says so in `[question-shape-drift]`; step 2 line 50 assigns the drift check to step 3, so the step-2 plan and this plan disagree about who owns it, and one of them must own it.

## 5. What must be added before the slices start

Name the ungated window or the with-and-without-examples comparison for the O arms, and set `Shape gates: on` for the O arms only after it, or split the config so the kappa-based arms turn on first. The key is already opt-in, so this needs no new mechanism beyond a sequencing statement or a second value.

Close the absent-author leak: where the author letter is absent and the juror letter is present, decide that the juror letter is the reading for the H refusal and the disagreement arm, or that an absent author letter with a juror letter answers `person`.

State which step writes the juror letter on a fleetd-written ticket plan, or state that the admission arm reads `unread` for those plans until step 1's `[question-who-approves-the-ticket-plan]` is decided.

State whether a person's approval of an O or disputed plan satisfies the admission arm.

Add the two missing caller tests (`transitions/plan.ts:339`, `board/src/server/approve.ts:328`) to the first slice, and make the shape reading a required parameter on every call.

Manifesto checklist: 1 yes, the field and the juror files are tracked in git. 2 yes, `Shape gates:` is a project key and Plot sets its own. 3 yes, every outcome is a named refusal or a route with a reason. 4 yes, opt-in, absent reads `off`. 5 the O arms are the part whose removal costs least on today's evidence, which supports turning them on last. 6 yes, a person can read the two letters and the `Domain expert:` line. 7 yes, the arms are mechanical; the V and A slicing rules stay with the lens. 8 yes, no effort tracking. 9 partly: an O plan, about 26% of agreed plans, must carry a `Domain expert:` line and a `### Domain examples` section; in Plot the domain expert is the operator (story line 497), so the ceremony is one name and one example for a small O plan, which scales acceptably.

Scope: six slices over approval, the lens prose and admission is the right size for one plan. The admission slice depends on three step-1 branches and on step 1's open approval question, so it is the slice most likely to wait; that does not block the other five.
