Position: amend

## 1. Round-1 amendments and their account of main

Read at `e0dc0cca9` on `idea/feature-shapes-gates`, against step 2 at `origin/idea/feature-shapes-checks` (`5d46de894`), step 1 at `origin/idea/feature-shapes-routes` and the follow-up at `origin/idea/feature-shapes-admission`. No tests were run.

Amendment 1 (admission arm) holds. `[decision-triage-routes]` (plan line 69) drops the arm that read the shape at admission, writes a `next-sprint` route line for a Draft ticket plan instead, and slice 10's test asserts that `admitByCycle` admits a person-approved disputed plan beside its route line (line 127). `[decision-approval-fixes-the-shape]` (line 58) states that nothing after approval reads the shape.

Amendment 2 (cause and four callers) holds. `personCause` (line 60) names the shape causes and both letters, `approvalArm` takes the reading as a required parameter with `{ gates: 'off' }` (line 59), and slice 2 tests the workflow, the transition, the entry and the board route (line 95). The cited code matches: `approvalArm` reads only `phase` and `review` (`packages/domain/src/rules/approval-arm.ts:20-25`).

Amendment 3 (unread letter) holds in design. `juror-only` reads the juror letter as the plan's letter (line 61), `shape-h` fires on either letter (line 62), and slice 9 starts the juror round for fleetd's ticket plans (line 123). Slice 2's `waits:` does not match it; see question 2.

Amendment 4 (read the head, two files, unparseable letter) holds: `[decision-gate-reads-the-head]` (line 56) and slice 1's test of a juror file present only at the plan PR head (line 91).

Amendment 5 (O window) holds in form and not in size; see question 4. The plan's 30 juror-O plans is below the minimum sample step 2 fixed for the same test.

Amendment 6 holds. `true` reads `on` and any other word refuses `shape-gates-unrecognised` (line 55), matching `readSwitch`'s literal `true` (`packages/fleet/src/shared/fleet-settings-store.ts:223`) and `releaseHoldModeOf`'s `auto` (`packages/domain/src/rules/release-hold.ts:24`). Slice 6 builds the card reasons the Board impact names; every refusal has a next step; the order is stated (line 66).

Amendment 7 holds: slice 7 owns the drift check, as step 2 assigns it.

The person-touch claim holds: `fleetScope` answers `plan-pr` for an `idea/` head (`packages/domain/src/rules/fleet-scope.ts:125`), and `Plan PRs: required` is set.

## 2. Slices, order and tests

Slices 1 to 8 each name a failing-first test and wait only on step 2's `-field` and `-lens` branches, which step 2 names (step 2 lines 105 and 125). They can land in the stated order.

Slice 2 claims that "a ticket plan of a fleetd-planned ticket with no round answers person", but its `waits:` names only step 2's branches. Knowing that fleetd planned a ticket needs the start record that `feature/fleetd-plans-same-sprint-tickets` writes, and that branch is in the admission follow-up plan (`a-sprint-ticket-joins-its-sprint.md` line 69), not in step 1 as plan line 61 still says. Either slice 2 waits on that branch, or the `shape-juror-absent` arm moves to slice 9, which already waits on it.

Slices 9 and 10 wait on the follow-up plan's branches, and that plan's first slice `feature/auto-admit-switch` waits on the open `[question-who-approves-the-ticket-plan]` (follow-up line 57 and 65). Slice 9 also does nothing until `Auto-admit` is on, because fleetd writes ticket plans only then. So the two slices can wait without bound, and this plan cannot be delivered while they do.

## 3. What the change can destroy, hide or stall

Destroy: nothing. Every outcome is a named refusal, a person arm with its cause, or a route line, and `Shape gates` absent or `off` restores today's approval.

New defect, transient route: slice 10 writes `next-sprint … shape-juror-absent` for a fleetd ticket plan with no round (line 127), and slice 9 starts that round on the same pass. The order of the two passes is not stated, so the route line can be written before the juror verdict exists, and "a second pass writes nothing" keeps it after the round agrees. The escape-hatch measure then counts a plan that was only waiting for its juror as deferred to the next sprint.

New defect, two routes for one finding: step 1 writes one `route` line per finding with PR, head and plan (step 1 `[decision-route-record]`), and `sprintFindings` gives "one result per finding" read per PR and head (step 1 `[decision-routes-count]`). The plan does not say which PR and head its shape route line carries. If it carries the finding's PR and head, `sprintFindings` reads a `same-sprint` and a `next-sprint` route for one finding; if it carries the plan PR, the sprint close never counts it because a Draft plan is not a sprint member.

Stall: a disputed, O or juror-absent ticket plan stays Draft until a person approves it. That is the story's triage row "Ticket, next sprint" (story line 330), and the route line records it, so it is a route and not a silent stall.

## 4. Fit with the story's goal and decisions

Routing disputed and O plans to a person moves the factory toward the goal. Planned sprint items are approved before sprint start, outside the window "between sprint start and sprint review" (story line 15), and a person already merges every plan PR. For tickets born in the sprint, a `next-sprint` route is a route under `[decision-sprint-reach]`, so completion still counts them. The gate keeps the riskier plans with a person if `[question-who-approves-the-ticket-plan]` is later answered with an unattended approval, which is the story's intent.

Routing juror-absent plans to a person moves away from the goal in the transient case of question 3, because a plan that would agree within the same hour is counted as needing a person.

The O window does not let the prospective test measure what it promises. Step 2's `### Prospective test` fixes the analysis before the first letter: Fisher's test per plan, O against the rest, minimum sample about 64 O plans by juror letter, about six months, and "No result is read before the minimum sample" (step 2 lines 69-72). This plan switches to `all` after 30 juror-O plans (line 65), which ends the ungated window at half that minimum, and adds a before/after comparison that step 2 did not pre-register. At 30 plans per arm, a drop from 31% to 12% is detected with a power of roughly 40%, so the re-decision clause of `[question-shape-hypothesis]` (line 73, "if the comparison then shows no O effect, they are re-decided") is likely to remove a gate that works. That is the round-1 failure moved later, not removed.

The disagreement gate conflicts with step 2's second record. Step 2 states that the author-against-juror pair "has never been measured; step 3 reads this kappa before it gates on the pair" (step 2 line 73). This plan turns the disagreement gate on with `on` as soon as step 2 lands, on the strength of kappa 0.80 between two blind readers (line 38). The author is not blind and, unattended, is an agent writing its own letter, so the disagreement share can be above one in seven, and every extra disagreement is a person touch or a `next-sprint` route.

Under `on` the O arm is not ungated: a juror-O plan with a different author letter takes the person arm and may be amended before approval (line 65). The 30 or 64 counted plans should record which O plans were disputed, so the comparison can exclude or stratify them.

Ten slices are more than the gates need as one deliverable. Slices 1 to 8 form one unit over approval, drift and lens prose and depend only on step 2. Slices 9 and 10 are fleetd passes over ticket plans that depend on the follow-up plan and its open question. Moving slices 9 and 10, with the `shape-juror-absent` cause, to the follow-up plan or to a plan of their own lets the approval gates deliver when step 2 lands, the same split step 1's panel made.

Manifesto checklist. 1 yes: the field, the juror files and the config key live in git. 2 yes: `Shape gates` is opt-in per project and Plot sets its own. 3 yes: every outcome is a named refusal with a next step, and an unrecognised word refuses rather than turns the gates off. 4 yes: absent reads `off`. 5 the O arms are the part whose removal costs least on today's evidence, which supports holding them behind `all`; the route line for `shape-juror-absent` is removable without loss if the round is pending. 6 yes: a person can read the two letters and the juror file with git. 7 yes: the gates are mechanical and the V groundwork and A tracer judgements stay with the lens. 8 yes: no effort tracking. 9 acceptable: an O plan under `all` owes one `Domain expert:` line and one example, which is small for a small O plan.

## 5. What is still missing before the slices start

Align `[decision-o-arms-window]` with step 2's `### Prospective test`: either wait for step 2's minimum sample of about 64 juror-O plans, or add the before/after comparison with its own minimum sample to step 2's test before the first letter is recorded, and state that a null result below that sample does not re-decide the O gates.

Resolve the conflict with step 2's second record: make Plot's `Shape gates: on` commit wait for the author-against-juror kappa from `shape-tally` and name the value that licenses the disagreement gate, or amend step 2's sentence and state why blind-reader kappa is enough.

Fix slice 2's dependency: wait on `feature/fleetd-plans-same-sprint-tickets` or move the `shape-juror-absent` arm to slice 9, and correct line 61, which still calls that branch step 1's.

Write no `shape-juror-absent` route while fleetd's shape round for that head is started and not ended; write it only where the `Interrogate command` is absent or the round ended with no verdict, and test that order.

Name the PR and head the shape route line carries and how `sprintFindings` reads it beside the finding's `same-sprint` line, with a test in step 1's `sprint-findings.test.ts` terms.

Recommended, not required: move slices 9 and 10 to the follow-up plan or a separate plan so slices 1 to 8 can deliver without `[question-who-approves-the-ticket-plan]`.
