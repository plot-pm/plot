# Panel: a-sprint-ticket-joins-its-sprint

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, factory-fit), on the plan at `380367480`, its first panel round. All three found the code citations correct at `f37d68c7e` and every `waits:` naming a real step-1 slice; correctness confirmed the `Auto-admit` switch and the Approved requirement in `admitByCycle`. None ran the project's tests. operator judges it worth building now: the sprint write, about 5 to 6 items per sprint, goes away even while a person still merges each ticket plan's PR.

## What all three found

- **The approval question blocks work that does not depend on it (operator, factory-fit).** The first slice, `feature/auto-admit-switch`, waits on `[question-who-approves-the-ticket-plan]`, and every later slice waits on it through the first. The switch, `admitByCycle`, the `admit` verb and the receipt gate do not depend on the answer; only the claim of closing the gap does.
- **An unattended approval path already exists (factory-fit).** `plot-approve.sh` approves unattended under `Review: pr` once the plan PR is out of draft and merges it (`skills/plot-approve/SKILL.md:125-127`, `:394`), and the panel gate already refuses a `reject` (`:231-234`). The missing rule is who takes a cycle plan's PR out of draft; one answer inside the story's decisions is that fleetd marks it ready on a unanimous panel `proceed`. Until the plan decides this or names the plan that will, about 5 to 6 person acts per sprint remain, because `planAutoDispatch` has no sprint test and approval is the only gate.
- **Admission can undo a person (correctness, operator).** `addSprintMember` revives a struck or deferred line (`sprint-member.ts:382-383`) and `admitByCycle` refuses `already-member` only on a live line, so the next pass re-admits a plan a person removed or deferred. Refuse wherever the sprint holds any line for the plan.

## Where they add to each other

- factory-fit: the Idea runs would fail as specified — unattended `/plot-idea` writes no plan without `Type:` (`skills/plot-idea/SKILL.md:336-340`) and without `Design: no` ignores the title (`:273`), so every run would end `ticket-plan-missing`; state what the Idea prompt carries.
- correctness: a successful run's Draft sits on an `idea/` branch under `Plan PRs: required`, so a search of default-branch plans raises a false `ticket-plan-missing`; a start record with no pid after a crash before the spawn has no defined reading; `plot-sprint-member.mjs` commits locally and pushes nothing (`sprint-member.ts:376-420`), so two fleetd machines can each commit the same admission; the state gate is a hook on an agent's `git commit`, so it never sees `admit`'s own commit and the receipt is never consumed; the gate slice's test asks the sprint-member gate, not the state gate the decision names.
- operator: nothing caps Idea runs per pass (`runAutoDesignPass` starts at most one); retrying a run that wrote no plan means deleting a state file by hand; turning `Auto-admit` off says nothing about a run in flight; and `plot-state-receipt.sh --unowned` (line 11) could write a receipt for an admission line — test that it cannot.

## A shared blind spot

All three examined admission on this machine. None asked where the ticket record, the start record and the route lines live when fleetd runs elsewhere or restarts on a new machine: every input `admitByCycle` reads is local state under `.plot/state/`, while the sprint file it writes is shared. Step 1's round-1 panel raised the same locality for the close. Name the machine the cycle runs on and what another machine's fleetd reads.

## Required amendments

1. Remove the approval question from the first slice's `waits:`; only a slice whose behaviour depends on it waits on it.
2. Decide unattended approval of a cycle plan (for example fleetd marks the plan PR ready on a unanimous panel `proceed`, and `plot-approve.sh` approves) or name the plan that will; state the person acts that remain until then.
3. Refuse admission wherever the sprint holds any line for the plan, live, struck or deferred, with a named refusal.
4. State what the Idea prompt carries (`Type:`, `Design: no`, the ticket, the finding) so a run writes a plan.
5. Search the plan where the run writes it (the `idea/` branch or its plan PR) before raising `ticket-plan-missing`; define the no-pid start record.
6. Push the admission through `plot-push-main.sh` under its lock, consume the receipt in `admit`'s own commit, and point the gate test at the state gate; test that `--unowned` cannot write an admission receipt.
7. Cap Idea runs per pass, give a controller to retry a run that wrote no plan, and state what `Auto-admit` off does to a run in flight.
8. Name the machine the cycle runs on and what another machine reads.

Verdicts: `correctness.md`, `operator.md`, `factory-fit.md` in this directory.
