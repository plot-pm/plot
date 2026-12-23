Position: amend

Read at `80f538428` in the `fs-routes` worktree: the amended plan, the round-1 panel and verdicts, CLAUDE.md, and the cited code. No tests were run. The verdict judges whether each rule gives the right answer in every case.

## 1. Round-1 amendments against the plan and current main

Amendment 1 (split) holds. Slices 8–10 left this plan; `fs-admission/docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md` carries them, and its lines 19–25 and 45–49 carry amendment 8 (the `Auto-admit` switch off by default, the start record written before the start, `ticket-plan-missing`, `plan-not-approved`, `already-member`).

Amendment 2 (every severity) holds in design. `[decision-every-severity-is-recorded]` (plan:56) writes route lines for every reviewed head, and `[decision-what-a-medium-route-does]` (plan:57) names what each MEDIUM and LOW route does. Two gaps remain in the rule, see question 3: the once-check is a presence test, and the writer covers only PRs that are still open when it runs.

Amendment 3 (settle `[question-ticket-holds-pr]`, fix the accepted-status condition) holds. `[decision-ticket-route-is-fixer-first]` (plan:58) keeps fixer-first. `[decision-reroute-earns-acceptance]` (plan:61) replaces `exhausted` with an accepted reading. The plan's account matches main: `reviewStatus` needs `exhausted` (`packages/domain/src/rules/ticket.ts:47-58`, the test at `:54`), and `ticketTick` passes `fixerAttemptsExhausted(attempts, 'high')` to `writeAccepted` (`packages/fleet/src/shared/auto-ticket.ts:274`), which refuses `status-not-earned` (`:205-206`). The slice "Reroute earns acceptance" adds the `auto-ticket.test.ts` case that round 1 asked for.

Amendment 4 (reroute as an outcome the arm reads, one ticket opener) holds. `[decision-reroute-is-an-outcome]` (plan:60) adds `rerouted` to `FixerAttemptSchema`, which is strict today (`packages/domain/src/entities/fixer-attempts.ts:62-79`), so the "fails before" claim of the schema test is correct. `fixerReadingOf` (`packages/domain/src/rules/fixer-attempts.ts:203-215`) is the right place to expose it. `ticketTick` stays the only opener.

Amendment 5 (bind routes to the head) holds. `[decision-routes-bind-to-the-head]` (plan:55) reads only the current head's verdict file (`reviewVerdictPath`, `auto-fixer.ts:163`), and `[decision-ticket-carries-its-route]` (plan:62) keys the ticket's route by head. The ticket record today holds `heads` and no route (`packages/domain/src/entities/ticket-record.ts:23-40`, strict), as the plan states.

Amendment 6 (a person's controller exit from `route-next-sprint`) holds in shape. `[decision-route-decide]` (plan:63) names the verb, the record, the refusals and the gate. It carries two defects, see question 3: `already-decided` blocks a second decision after a reroute, and `not-held` refuses where the ticket open failed.

Amendment 7 (which routes count) holds in shape. `[decision-routes-count]` (plan:64) names five results and counts three. The result definitions do not partition the cases that fixer-first produces, see question 2.

The plan's Motivation claims match main where checked: `RunLogStepSchema` has no `route` or `person` (`packages/domain/src/ports/run-log.ts:39`), the idle clock reads only `outcome === 'moved'` (`packages/domain/src/rules/slice-idle.ts:96`), `merge.ts:406` refuses `review-not-passed`, `whoseTurn` answers `nobody` only for a `SPENT_HOLDS` reason or a refused start (`packages/domain/src/rules/whose-turn.ts:63-66`), so adding `route-next-sprint` there is the correct change, and `highStep` checks `!fixer.highExhausted` before the ticket record (`packages/domain/src/rules/slice-pr-next.ts:364`).

## 2. Whether each slice builds what it claims, in order, with failing-first tests

Slices "Route and person steps", "Person lines", "Reviewer routes", "Ticket route per head" and "Reroute earns acceptance" build what they claim, and their named tests fail before the change for the reason given (enum, strict schema, `exhausted` false).

The order lands. Each later reading reads absent as `unrouted`, no reroute, or no decision, so every intermediate main behaves as today. "Reroute earns acceptance" lands before "Route decision", so its person-accept term reads false until the record exists, which is safe.

**Defect: the result partition has holes in the two commonest fixer-first outcomes.** `[decision-routes-count]` gives `fixed` only to a finding routed `fixer` whose head got a pushing fixer-end, and `ticketed` only to a finding routed `same-sprint` that a ticket covers. Under fixer-first, a HIGH routed `ticket` that the fixer fixes and pushes is neither (not routed `fixer`, no ticket). A HIGH routed `fixer` whose budget is spent and whose ticket covers the head is neither (not routed `same-sprint`, no push). A HIGH routed `fixer` that the fixer reroutes to `ticket` has two route lines on one head (the reviewer's `fixer HIGH` and fixer-end's `same-sprint HIGH`), and the plan says neither which wins nor how the reroute line maps to its finding. `sprintFindings` must state the result by action taken, not by route written: a pushing fixer-end gives `fixed` whatever the route, a covering ticket with route `same-sprint` gives `ticketed`, one with route `next-sprint` gives `deferred`, and a later line on the same head replaces an earlier one. The test list must add these three cases.

**Defect: MEDIUM results overlap HIGH tickets.** A MEDIUM routed `ticket` on a head whose HIGH ticket covers that head satisfies `ticketed` (routed `same-sprint`, a ticket covers the head) and also `recorded` (a MEDIUM `ticket`). A MEDIUM routed `next-sprint` on a head whose ticket carries `next-sprint` satisfies `deferred` and `recorded`. `[decision-what-a-medium-route-does]` says both are records, so the counted share overstates. The rule must say that `ticketed` and `deferred` need severity HIGH, and a test must cover a MEDIUM `ticket` beside a covering HIGH ticket giving `recorded`.

**Gap: finding identity is undefined.** `sprintFindings` counts "once per finding" and "a re-reviewed head of the same finding gives one row", but a `route` line carries the PR, the head, the route, the severity and the reason, and no finding identifier. Nothing says how two lines on two heads are recognised as one finding. The plan must name the key (for example the finding's ordinal plus severity in the verdict, written into the outcome) or drop the "one row across heads" claim and count per head.

**Gap: arm tests miss the cases where the rule order matters.** "Arm reads routes" tests next-sprint only with an unspent budget. The budget is per PR (`fixerAttemptsSpent` counts all heads, `fixer-attempts.ts:31-34`), so a later head can arrive with the budget already spent. Under the current order (`slice-pr-next.ts:364-373`) a spent budget goes to the ticket and then `write-status`, and the accepted reading is true by budget. The next-sprint check must sit before the budget check, and a test must hold `route-next-sprint` on a head whose budget is spent. "Fixer reroutes" tests `rerouted` to `ticket` answering `ticket`, and needs the next case too: the same head with a covering ticket answers `write-status` `ticket-accepted`.

**Gap: the route-decide accept has no fleet test.** The slice tests the arm answer (`slice-pr-next.test.ts`) and the board controller, but not that `writeAccepted` passes the person-accept reading. This is round 1's first defect in a new place: the arm answers `write-status`, and the fleet can still refuse `status-not-earned` if the ticket pass does not read the decision record. Add an `auto-ticket.test.ts` case: an accept record for the head, budget left, a covering ticket, writes `success`.

## 3. What the change can destroy, hide or stall

**Stall: `already-decided` locks a hold that a reroute re-creates.** A person answers `route-decide fixer` on head H. The fixer runs on H and writes `PLOT-REROUTE next-sprint` with no commit, so the head stays H. `highArm` reads the reroute and holds `route-next-sprint` again. `route-decide` now refuses `already-decided` for H, so the person has no controller exit; only a new push or a merge outside the controllers moves it. The plan also does not order the decision record against the reroute: if the record wins, the arm answers `fixer` again until the budget is spent, and then the accepted reading (budget spent) merges a HIGH that the fixer called next-sprint. The plan must state one order (a reroute after the decision overrides it) and scope `already-decided` to decisions made after the head's last reroute.

**Unspecified: `route-decide fixer` on a spent budget.** "`fixer` answers `fixer` and spends an attempt as today" does not say whether it overrides the budget. If it does not, a person's `fixer` on a spent budget reaches the accepted reading and writes `success` at once, which is an accept the person did not choose. If it does, the budget no longer bounds attempts. The plan must name the answer, for example refuse `budget-spent` in `routeDecide`.

**Stall without a person exit: a failed ticket open on a next-sprint HIGH.** `[decision-next-sprint-holds]` holds only once the ticket covers the head. While the open fails the arm keeps answering `ticket`, `whoseTurn` answers `fleet`, so no `nobody` line and no notification reach a person, and `route-decide` refuses `not-held`. The only ticket open on this machine failed (`tracker-unaskable`, plan:58). The refusal is named once in the run log, which is recoverable by a push, but the person is not told and has no verb. The plan should hold `route-next-sprint` (or a `ticket-open-failed` `nobody` cause) on a next-sprint head whose ticket open failed, so that the notification and the controller reach it.

**Lost record: the once-check is a presence test over a multi-line write.** fleetd writes route lines where "no `route` line in the run log for that PR and head" exists (plan:56). A crash after the first of three lines leaves a line, so the restart writes the other two never. A reroute line or an `unrouted HIGH: routes-refused` line written for the head first also suppresses every per-finding line. `nobodyEpisodesOf` (`whose-turn.ts:101`) is a single-line episode, so the analogy does not carry. The writer must key each line by finding (the identifier question 2 asks for) and write the missing ones, and its test must cover a run log holding one of two lines.

**Lost record: a MEDIUM-only PR can merge before the writer runs.** The writer reads open PRs. A PR with no HIGH gets `success` and may merge in the same tick or before the next pass, and its lines are then never written. The close reads verdict files too (plan:65), but the plan does not say it derives rows from a verdict with no route lines. The writer should cover PRs merged since its last pass, or the close should read routes from the verdict file where the run log holds none.

**Inconsistent vocabulary: `drop`.** `[decision-route-record]` lists `drop` as a route, and `reviewRoutes` refuses a HIGH `drop`, which implies a MEDIUM `drop` is allowed. But the per-finding form is `Route: fixer|ticket|next-sprint` and the `Routes:` line has no `drop` column (plan:54), so a reviewer that writes `drop` for a MEDIUM makes the sums disagree and the whole verdict reads `unrouted`. Either remove `drop` or add it to both forms with its result (`recorded`).

**Minor: the refusal line names HIGH for any verdict.** A refused verdict writes `unrouted HIGH: routes-refused` even when it counts no HIGH, so the close lists a HIGH row that does not exist. Write the severity of the refused verdict's worst finding, or a severity-free outcome.

**Minor: a partial fix plus a reroute.** The fixer must stop with no commit where any fix leaves the slice, so in-slice HIGHs on the same head go to the ticket with the out-of-slice one. `reroute-after-commit` refuses the mixed case by name, and the next head re-reviews, so nothing is lost. The fixer prompt should state this all-or-nothing rule so the fixer does not fix half and then lose the reroute.

Recoverable as written: a missing or unreadable verdict reads `unrouted` and keeps today's fixer; an unreadable decision record holds as `unread`; a ticket record without `routes` reads no route; route and person lines do not move the idle clock.

## 4. Service to the story's goal and decisions

The plan serves the goal for the record half. Fixer-first with a reroute keeps a second check before any HIGH merges, and a HIGH routed `ticket` now reaches an accepted status with budget left only through the fixer's reroute or a person, which matches the round-1 settlement and `[decision-routes-first]` (no shape letter is read). A next-sprint HIGH stops for a person, which is a person touch the plan names (plan:27) rather than hides. The completion measure counts only acted-on routes, which answers round 1's shared blind spot, once the partition holes in question 2 are closed. Without those, the counted share is wrong in both directions: fixer-fixed ticket routes are lost and MEDIUM records are counted.

## 5. Missing before the slices start

Define `sprintFindings` results by action taken, give `ticketed` and `deferred` a HIGH-only scope, define how a reroute line replaces the reviewer's line, and name the finding key; add the five tests listed in question 2.

Order `highArm`'s reads: next-sprint before the budget, a reroute after a decision overrides it; test next-sprint on a spent budget.

Scope `already-decided` to the head's last reroute, and name what `route-decide fixer` does on a spent budget.

Give a next-sprint head whose ticket open failed a `nobody` cause and a held state that `route-decide` accepts or names.

Make the route-line writer idempotent per finding and reach PRs that merged before it ran.

Resolve `drop` and the HIGH-only refusal line.

Add an `auto-ticket.test.ts` case for a person's accept writing `success` with budget left.
