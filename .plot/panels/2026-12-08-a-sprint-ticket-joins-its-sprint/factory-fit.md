Position: amend

## 1. Stated cause and code claims against main

The code claims hold on the worktree's base (`380367480`, parent `f37d68c7e`). `sprint-member.ts:237-240` refuses every writer verb under `PLOT_UNATTENDED=1`. `auto-dispatch.ts` holds no occurrence of the word `sprint` (grep count 0), so `planAutoDispatch` at `:452` dispatches an Approved plan whatever its sprint membership. `auto-design.ts:515` reads `readSwitch(opts, 'autoDesign')`, and `fleet-settings-store.ts:71` declares `Auto-design`. `sprint-member.ts:391` (domain transitions) writes `Reprioritized` for a live member instead of refusing. `planOfIssue` is at `plan-reference.ts:305`, and `activeSprintOf` is at `sprint-ticket-record.ts:165`.

One claim is imprecise and it decides the plan's factory value. The Motivation says "`Plan PRs: required` makes a person merge its plan PR before it is Approved". `Plan PRs: required` only requires an idea branch and a plan PR (`skills/plot-idea/SKILL.md:107-121`). Under `Review: pr`, `plot-approve.sh` already approves unattended when the plan PR is non-draft, and merges the PR itself (`skills/plot-approve/SKILL.md:125-127`, `:394`). The person's act today is taking the draft PR out of draft, and the existing panel gate refuses a newest-round `reject` in both modes (`skills/plot-approve/SKILL.md:231-234`). So an unattended approval path exists in code; what is missing is a rule for who marks a cycle plan's PR ready.

The story data matches: 6.2 and 5.3 sprint additions per sprint, each with "approved" in the scope-change line (the W51 sprint file shows "approved 2026-12-07" on five lines added that day).

## 2. Slices, order and tests

The order is buildable: switch, planning pass, rule and verb, receipt gate, fleetd admission pass. Each test list names a test that fails before the change, and the cross-plan `waits:` name the step-1 slices whose records the passes read.

The first slice waits on `[question-who-approves-the-ticket-plan]`, and through it every later slice waits too. The switch, `admitByCycle`, the `admit` verb and the receipt gate do not depend on the answer: they admit an Approved plan however it was approved. As written, nothing starts until the question is answered, and the answer changes none of these four slices. Only the fleetd admission pass's usefulness depends on it.

The planning slice does not say what the `Idea command` prompt carries. Unattended `/plot-idea` stops and writes no plan unless the prompt gives the `Type` (`skills/plot-idea/SKILL.md:336-340`), and writes `State: Draft` unless the prompt says `Design: no` or `Design: yes` (`:273`). Without those lines in the prompt, every run ends `no-plan` and the `ticket-plan-missing` outcome fires on every ticket. The test list should assert the prompt holds the ticket key, `Type:` and `Design: no`.

## 3. What the change can destroy, hide or stall

Destroy: `admit` writes into Should only and refuses `already-member` at write time, so the reprioritize path at `sprint-member.ts:391` is never taken. A sprint line can be removed by a person with `plot-sprint-member.mjs`; recoverable.

Hide: the receipt gate keeps a hand-written "admitted by the cycle" line from passing as the cycle's work, which protects the story's measure that the person touch is gone (story, "Route record", point 3). A cycle plan that a person approved still gets the line "admitted by the cycle", so the line alone cannot show that no person touched the ticket; the `person` step of step 1 must record the approval for the measure to stay honest. The plan does not name this.

Stall: a run that writes no plan settles `no-plan`, writes one `nobody` line and is not retried, so a person sees it and removes the record. With the approval open, every cycle plan stalls as a Draft on an `idea/` branch until a person acts; nothing in the plan names that state on the board, so the stall is visible only as a draft PR.

Volume: the story sets no capacity bound ("Admission cycle", last paragraph), and the plan follows that. The switch is off by default, so a burst like W43 and W44 cannot start Idea runs in a repository that did not opt in.

## 4. Fit with the story's goal and decisions

The plan follows `[decision-admission-sprint-item]` closely: the five conditions of `admitByCycle` are the story's conditions 1 and 2 plus a `Done when`, and the scope-change wording is the story's. It follows `[decision-routes-first]` by building on the step-1 route record.

It does not close the gap the story names as its reason. The story says the automated plan, slice and estimate cycle "is what can replace that approval" (story, "Sprint-goal data", point 3) and that a same-sprint ticket gets an "automated plan, slice and estimate" (`[decision-triage-routes]`). Because sprint membership gates no dispatch (`auto-dispatch.ts`, no sprint test), the approval is the only gate between a ticket and unattended work. With approval left to a person, the plan removes the sprint write but leaves one person act per ticket, 5 to 6 per sprint, between sprint start and review. The plan says this itself ("moves a person's touch from the sprint write to the approval").

An unattended approval inside the story's decisions can reuse what exists. For a plan that `admitByCycle` would admit (finding on a current sprint item, routed same-sprint), fleetd runs the `challenge-the-plan` panel; on a newest round where every juror names `proceed` (no `amend`, no `reject`), fleetd marks the plan PR ready and runs `plot-approve.sh` unattended, which already reads a non-draft PR as the approval and already refuses a panel `reject`. Any `amend` or `reject` writes a `nobody` line and leaves the plan to a person. This keeps the decision mechanical, keeps the narrow scope of `[decision-admission-sprint-item]`, and keeps a person for the judgement cases that `[decision-triage-routes]` sends to the next sprint. `[decision-who-sets-shape]` point 5 (an O shape needs a person) cannot be applied before step 2's `Shape` field, which argues for keeping the switch off until the shape exists or for one juror lens that refuses an O reading.

The plan should decide this, or name the plan that will. Leaving it as an open question that blocks the first slice puts the story's largest gap behind a question with no owner and no date.

## 5. Missing before the slices start

- Decide `[question-who-approves-the-ticket-plan]`, here or in a named successor plan; the unanimous-`proceed` panel over the existing `plot-approve.sh` unattended `pr` path is one answer inside the story's decisions.
- Remove the `waits` on the question from `feature/auto-admit-switch`, so the four slices the answer does not change can land.
- Correct the Motivation: a person marks the plan PR ready; `plot-approve.sh` merges it (`skills/plot-approve/SKILL.md:394`).
- Name the `Idea command` prompt content (ticket key, `Type:`, `Design: no`) and test it, so unattended `/plot-idea` does not stop at `:336`.
- Name how the measure tells a person-approved admission from an unattended one (the `person` step of step 1 on the approval).

Manifesto checklist: Q1 the records are git and state files, no new dependency. Q2 tracker spelling is kept (`#3006`, `PROJ-123`), no project name. Q3 every refusal is named, and a missing plan reaches a person through `nobody`. Q4 `Auto-admit` is off by default, an opt-in. Q5 removing the receipt gate would lose the honesty of the measure line, so it stays. Q6 a person can run `admit` by hand. Q7 the passes and the rule are mechanical. Q8 no effort tracking. Q9 five slices for two fleetd passes, a verb and a gate scale with the change. The plan passes the checklist.
