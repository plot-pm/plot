# Panel: a-finding-gets-a-route-inside-its-sprint

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, factory-fit). All three read the plan at `fd1f46cc3`, the story and the cited code on `origin/main` (`95395dfb7`); operator also counted this machine's run log. None ran the project's tests. All three found the plan's code citations correct and slices 1–7 sound in order.

## What all three found

- **A person still approves every ticket plan (all three).** fleetd's ticket plan is a Draft on an `idea/` branch; `Plan PRs: required` makes a person merge its plan PR before `admit` can run, and no fleet code calls approve (`auto-dispatch.ts:452` has no sprint test). The person touch at admission moves to approval rather than disappearing. `[question-who-approves-the-ticket-plan]` decides whether the admission half closes the story's largest gap at all.
- **A HIGH routed `ticket` goes wrong (all three).** correctness: the accepted-status write earns `success` only when the fixer budget is spent (`ticket.ts:51-57`, `auto-ticket.ts:205,275`), so a HIGH routed `ticket` stays at `failure` behind one `status-not-earned` refusal. operator and factory-fit: it merges with no second look, while the ticket path behind it ran once on this machine (one `ticket-open` line in 7,398, `failed: tracker-unaskable`, 0 ticket records). Settle `[question-ticket-holds-pr]` before slice 4 and keep the fixer-first path until then.
- **MEDIUM findings get a route but no record (operator, factory-fit).** Route lines are written only when fleetd acts on a HIGH; a PR whose worst finding is MEDIUM (123 of 258 first-pass PRs in the story) gets no route line and no ticket. The plan's "every severity" claim is false as sliced.

## Where they add to each other

- correctness: a fixer reroute does not change what `highArm` reads — the attempt record has no outcome field (`fixer-attempts.ts:55-80`), so the next pass starts a second fixer (`slice-pr-next.ts:364`); fixer-end opening the ticket adds a second ticket opener beside the ticket pass.
- correctness: routes are not bound to a head while the ticket record holds one ticket per PR, so mixed or changing routes can admit a ticket while the same PR is held next-sprint; `admitByCycle` does not require the plan to be Approved although `admit` runs unattended; the Idea-start record has no stated write point, so a crash starts the Idea command twice, and a run that writes no plan is never retried or named.
- operator: the new unattended actions (Idea runs, admission) have no `Auto-*` switch while this repo runs `Auto-design: false`; a `route-next-sprint` hold has no controller exit — `plot-ask.mjs merge` refuses it as `review-not-passed` (`merge.ts:403-408`) — so a person can only push a new head or merge outside the controllers, which writes no `person` line.
- factory-fit: split the plan — slices 1–7 make the main measure computable and stand alone; slices 8–10 (Idea pass, `admit`, fleetd admit) should become their own plan waiting on the approval decision; ten slices over two goals fails manifesto question 9. The `check-sprint-members.sh` refusal passes a hand-written admission line that cites a real sprint item.

## A shared blind spot

All three judged the routes by what fleetd does next. None asked who reads the `## Findings` table at sprint close or what decision it feeds: the story's measure counts findings with a route, but a route that nothing acts on (MEDIUM, next-sprint) is counted as handled. The plan should say which routes count toward sprint-goal completion and which only record.

## Required amendments

1. Split: slices 1–7 stay in this plan; the Idea pass and admission (slices 8–10, with `[decision-fleetd-plans-the-ticket]`) move to a follow-up plan that waits on the approval decision.
2. Route every severity: a PR with MEDIUM findings and no HIGH gets route lines, and the plan names what each MEDIUM route does.
3. Decide `[question-ticket-holds-pr]` before the HIGH arm changes; keep fixer-first until the ticket path has worked, and fix the accepted-status condition (`ticket.ts:51-57`) for a HIGH routed `ticket`.
4. Record the reroute as an outcome the arm reads, and keep one ticket opener.
5. Bind routes to the head they were written for.
6. Give the `route-next-sprint` hold a person verb through a controller that ends it and writes a `person` line.
7. State which routes count toward the story's completion measure.
8. For the follow-up: an `Auto-*` switch off by default, the Idea-start record written before the start, a named outcome for a run that writes no plan, `admitByCycle` requiring Approved, and a gate that refuses any admission line fleetd did not write.

Verdicts: `correctness.md`, `operator.md`, `factory-fit.md` in this directory.
