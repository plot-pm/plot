Position: amend

# Factory-fit juror, round 2

Lens: after the split, does this plan alone move the story's main measure and make it computable, is its slice count the right scope, which person touches remain after it lands, and does it pass the manifesto's checklist. Read on the worktree at `83fa67060` (the amendment `80f538428` plus an `Assignee:` line), the follow-up at `380367480` on `idea/feature-shapes-admission`, the story, and the cited code. Line numbers below are of the plan at `83fa67060`. No tests run.

## 1. Round-1 amendments against the plan and main

Amendment 1 (split) holds. The admission work moved to `2026-12-08-a-sprint-ticket-joins-its-sprint.md` (commit `380367480`), and plan:126 names it as step 1b, waiting on this plan's `route-run-log-steps`, `ticket-route-per-head` and `fleetd-acts-on-routes` slices. The follow-up carries `[question-who-approves-the-ticket-plan]` as its first slice's wait.

Amendment 2 (every severity) holds in design. `[decision-every-severity-is-recorded]` (plan:57) writes route lines for every head with a verdict file, independent of the arm, and `[decision-what-a-medium-route-does]` (plan:58) names what each MEDIUM route does: a record only, except a MEDIUM `fixer` listed beside a HIGH fixer run. The plan's claim that a verdict file exists for a LOW-only review matches `reviewVerdictPath` at `packages/fleet/src/shared/auto-fixer.ts:163`, as cited.

Amendment 3 holds. `[decision-ticket-route-is-fixer-first]` (plan:59) keeps the fixer first for `fixer` and `ticket`, and `[decision-reroute-earns-acceptance]` (plan:62) replaces `exhausted` with an `accepted` reading. The account of main is correct: `reviewStatus` takes `exhausted` and earns `success` only with it (`packages/domain/src/rules/ticket.ts:47-58`, test at `:54`), `writeAccepted` refuses `status-not-earned` (`packages/fleet/src/shared/auto-ticket.ts:205-206`), and the caller passes `fixerAttemptsExhausted(attempts, 'high')` (`auto-ticket.ts:274`).

Amendment 4 holds. `[decision-reroute-is-an-outcome]` (plan:61) adds `rerouted` to `FixerAttemptSchema`, which today has no outcome field (`packages/domain/src/entities/fixer-attempts.ts:62-79`, `.strict()`), has `highArm` read it before the budget, and leaves `ticketTick` the only opener.

Amendment 5 holds. `[decision-routes-bind-to-the-head]` (plan:56) reads routes only from the current head's verdict file, and the ticket record gains a per-head `routes` map (plan:63).

Amendment 6 holds. `[decision-route-decide]` (plan:64) adds `plot-ask.mjs route-decide` and `POST /api/route-decide`, refusing `unattended` first and writing a `person` line. The cited refusal on main is correct: `plot-ask.mjs merge` refuses a non-`success` review as `review-not-passed` (`packages/domain/src/workflows/merge.ts:406`).

Amendment 7 holds in form. `[decision-routes-count]` (plan:65) counts `fixed`, `ticketed` and `deferred` and reports `recorded` and `unrouted` apart. Its definitions diverge from the story's measure and leave cases unclassified (section 2 and section 4).

Amendment 8 belongs to the follow-up and holds there: an `Auto-admit` switch off by default, the start record written before the spawn, `ended: 'no-plan'` with a `nobody` line, `admitByCycle` requiring Approved (`plan-not-approved`), and a receipt that `plot-state-gate.sh` checks for an "admitted by the cycle" line.

## 2. Slices, order and tests

The plan has ten slices, not nine: route and person steps, person lines, reviewer routes, arm reads routes, ticket route per head, fleetd routes, fixer reroutes, reroute earns acceptance, route decision, sprint close findings (plan:78-116). Each names tests that fail before and pass after, with the failing reason.

The unrouted fallback still makes every slice landable alone: until `fleetd-acts-on-routes` lands, fleetd hands the arm `verdict: { read: 'absent' }` (`auto-fixer.ts:1077`), so `highArm` answers as today.

Order gap one: `fleetd-acts-on-routes` (slice 6) activates the `route-next-sprint` hold that slice 4 builds, and the hold's controller exit arrives only with `route-decide` (slice 9). Between those merges a HIGH routed `next-sprint` holds its PR with no controller exit, which is the defect round-1 amendment 6 named. It merges nothing and a new head ends it, so it is recoverable, but the plan must order `route-decide` before `fleetd-acts-on-routes`, or name the interval.

Order gap two: `fixer-reroutes` (slice 7) makes `highArm` answer `ticket` for a rerouted head, and the accepted reading arrives with slice 8. Between them the ticket opens and `writeAccepted` refuses `status-not-earned` on every pass. It merges nothing; swapping slices 7 and 8 removes the interval at no cost, because slice 8's test fixture can carry the `rerouted` field only if the schema exists, so the swap needs the field added in slice 8 instead. The plan should state which.

Classification gap in `sprintFindings` (slice 10), the slice that makes the measure computable: `fixed` requires route `fixer` and a pushing fixer-end; `ticketed` requires route `same-sprint` and a covering ticket (plan:65). Under `[decision-ticket-route-is-fixer-first]` the expected path for a HIGH routed `ticket` is a fixer run that fixes it, and that finding fits no result. A HIGH routed `fixer` whose budget is spent and which today's path tickets also fits no result. A HIGH the fixer rerouted to `next-sprint` has the reviewer's route line and the reroute's route line on one head, and "once per finding" does not say which wins. The slice's tests (plan:116) cover none of these three. The result must follow what happened on the head (fixer pushed, ticket covers, held and decided), with the route kept as a separate column, and the tests must include the three cases.

Finding identity: the test "a re-reviewed head of the same finding gives one row" (plan:116) needs a rule that matches a finding across heads, and verdict findings carry no identifier. The plan states no such rule. Without one, the close either counts a finding once per head or merges different findings.

## 3. What it can destroy, hide or stall

Destroy: nothing. Route lines and person lines append to the machine-local run log, the ticket record gains an optional field, and the close writes two new sections into the sprint file.

Hide: a reroute to `ticket` and a person's `accept` both write an accepted `success` with a HIGH open. Both are named, both need a covering ticket, and the reroute is the second check the round-1 panel asked for. A MEDIUM routed `ticket` or `next-sprint` opens nothing (plan:58); the close shows it as `recorded`, so it is visible and not counted as handled. That is the honest form of the blind spot round 1 named.

Stall: the `route-next-sprint` hold is a deliberate person touch with a controller exit and a `nobody` notification. The two order gaps in section 2 are stalls that merge nothing.

New defect from an amendment: `drop` is a valid route outcome in `[decision-route-record]` (plan:53), but the reviewer vocabulary is `fixer|ticket|next-sprint` (plan:55), a HIGH `drop` is refused, and `sprintFindings` has no `dropped` result. The story counts "dropped (not planned) with a reason" as a route (story:396). The value is unwritable and the story's third route is unrepresentable. Either remove `drop` or let the reviewer route a MEDIUM or LOW `drop` with a reason and count it.

## 4. Fit with the story's goal

Computable: yes for parts 2 and 3 of the story's sprint measure (story:393-397) and for escape-hatch use (measure 2, story:346), once the classification gap is closed. Part 1, "goal items delivered without a person", is not computed: `### Person touches` lists rows but attributes none to a goal item, and the person writers (plan:53) omit `continue` (answering a `PLOT-BLOCKED` question), `restart`, `amend` and `edit-hold`, each a person act between sprint start and review that a controller already sees. The scope-change lines in the sprint file still record the admission touch, so admission stays countable by reading the file.

Divergence from the story, not listed under plan:124: the story counts a same-sprint ticket as a route only when the finding is "fixed in the sprint" and counts "deferred with a reason" whether or not a ticket exists (story:396). The plan counts `ticketed` when a ticket covers the head, whether or not the ticket closes in the sprint, and counts a MEDIUM routed `next-sprint` with a reason as `recorded`, not deferred. The first makes the share look better than the story's definition, the second worse. Both must be listed as divergences or aligned.

Moves the measure: little, and partly downward, by design. This plan changes behaviour in three places: a HIGH routed `next-sprint` now waits for a person where today it reached an accepted status after two fixer attempts with no person, a reroute to `ticket` reaches acceptance one or two fixer runs earlier, and the fixer gets a scope rule. Same-sprint tickets still need a person to admit them until step 1b and its approval question land. The plan's gain is the instrument, which the story assigns to step 1 (story:458, `[decision-routes-first]`). The plan should say in its Motivation that the person-touch count can rise after it lands, so the first closed sprint's number is not read as a regression.

Person touches that remain after this plan: each `route-decide` on a `next-sprint` HIGH; each same-sprint ticket's admission into the sprint and its plan approval (step 1b, open question); `continue`, `restart` and `amend` on blocked or stalled slices; merges by hand; release approval, which the story places outside its scope (story:390); the close itself on a machine other than fleetd's (`[question-close-on-one-machine]`, plan:73).

## 5. Missing before slices start

Fix the `sprintFindings` classification so a HIGH routed `ticket` that the fixer fixed, a HIGH routed `fixer` that today's path ticketed, and a reroute on a head with a reviewer route each get one result, and add those tests to slice 10.

State the rule that matches one finding across heads, or drop the one-row-per-finding claim and count per head.

Resolve `drop`: remove it, or route a MEDIUM or LOW `drop` with a reason and count it as the story does.

List the counting divergences from story:396 under plan:124, or align `ticketed` and the MEDIUM `next-sprint` case with the story.

Reorder `route-decide` before `fleetd-acts-on-routes`, and state the order of slices 7 and 8.

Add `continue`, `restart` and `amend` to the person writers, or state why they are not person touches for the measure.

Scope: ten slices over one goal, the route record and the routing that feeds it, is acceptable. Slices 1 and 2 could be one slice, and the behaviour slices (4, 7, 8, 9) could stand as their own plan, but each slice is small and the record half alone cannot test the fixer reroute that makes `fixed` and `ticketed` meaningful. I do not ask for a second split.

## Manifesto checklist

1. Planning stays in git: the close writes the tracked sprint file; the run log, verdicts and ticket records stay machine-local, named in `[question-close-on-one-machine]`. Pass.
2. Project-agnostic: reads the plan's `builds:` and `Done when`, no project name. Pass.
3. Fails gracefully: unrouted and refused verdicts behave as today; every new refusal is named; the two order gaps merge nothing. Pass, with the reorder.
4. Convention over enforcement: the reviewer's route is advice the arm reads, and the fixer's scope stop is a rule with the marker read as the gate. Pass.
5. Removing it loses something essential: the route record and the close, yes; `drop` as an unwritable value, no. Amend.
6. A person can execute it manually: route lines, one `route-decide` verb, a readable `## Findings` table. Pass.
7. A smaller model can follow the mechanical parts: parsing `Routes:` and writing lines, yes; routing stays Frontier judgement in the reviewer and fixer. Pass.
8. Scheduling, not effort tracking: routes and person touches are scheduling facts. Pass.
9. Ceremony scales with the change: one goal over ten small slices after the split. Pass.
