Position: amend

## 1. Stated cause against current main

Read at `fd1f46cc3` in the `fs-routes` worktree. The plan's code claims hold where checked.

`highArm` starts the fixer on a trusted `failure` bound to the head and goes to a ticket only once `fixer.highExhausted` is true (`packages/domain/src/rules/slice-pr-next.ts:356-371`). It reads no finding content. `FIXER_ATTEMPTS_BUDGET = 2` (`fixer-attempts.ts:5`). `review.ts:643` writes `failure` exactly where `counts.high > 0`.

`RunLogStepSchema` holds no `route` or `person` step (`packages/domain/src/ports/run-log.ts:39`). `RunLogLine.outcome` is free text (`run-log.ts:72`), so the `<route> <severity>: <reason>` encoding fits the line shape. The idle clock counts only `outcome === 'moved'` (`slice-idle.ts:96`), so route lines do not move a slice's idle clock. That is the correct direction.

`reviewRequestBlock` (`review-verdict.ts:98`) takes no slice context. `fixerPrompt` says "MEDIUM and LOW findings are not yours" (`fixer-start.ts:87`). `.claude/agents/fixer.md` is 35 lines. `plot-sprint-member.mjs` refuses every write under `PLOT_UNATTENDED=1` (`packages/board/src/server/entry/sprint-member.ts:237`). `activeSprintOf` (`sprint-ticket-record.ts:165`) and `planOfIssue` (`plan-reference.ts:305`) exist as cited, and `planOfIssue` normalises `#3006` and `3006` to one key.

The verdict file is head-bound: `reviewVerdictPath` is `<common git dir>/plot/state/reviews/<pr>-<head>.md` (`packages/fleet/src/shared/auto-fixer.ts:163`). A route read from it is therefore bound to the head. The fixer and ticket passes currently pass `verdict: { read: 'absent' }` to the arms (`auto-fixer.ts:1077`), so the `fleetd-acts-on-routes` slice must add that read, and it does name it.

## 2. Whether each slice builds what it claims

**Defect: a HIGH routed `ticket` never gets its accepted status.** The plan says that the existing `write-status` with `ticket-accepted` follows once the ticket covers the head. The fleet writes that status through `writeAccepted` (`packages/fleet/src/shared/auto-ticket.ts:194-219`), which asks `reviewStatus(counts, ticket, exhausted)`. `reviewStatus` returns `failure` unless `exhausted` is true (`packages/domain/src/rules/ticket.ts:51-57`, "A HIGH is accepted only when the ticket is confirmed AND covers this head AND the PR's fixer budget is spent"). The caller passes `fixerAttemptsExhausted(attempts, 'high')` (`auto-ticket.ts:275`). A HIGH routed `ticket` spends no attempt, so the write refuses `status-not-earned`. The refusal is logged once per PR, head and reason (`auto-ticket.ts:280-283`), and the PR then stays at `failure` with nothing named. No slice names `reviewStatus` or `writeAccepted`, and the `slice-pr-next.test.ts` cases in "Arm reads routes" pass while the fleet stays stuck. The plan must change the acceptance condition to "exhausted, or every HIGH routed `ticket` on this head", and must add an `auto-ticket.test.ts` case in which a HIGH routed `ticket` with an unspent budget gets `success` written.

**Defect: a fixer reroute does not change what the arm reads.** `FixerAttemptSchema` has no outcome field (`packages/domain/src/entities/fixer-attempts.ts:55-80`). A rerouted attempt with `start` unset counts as one spent attempt (`fixer-attempts.ts:33-36`). On the next pass the head and its verdict are unchanged, the routes still say `fixer`, and `highExhausted` is false after one attempt. `highArm` therefore answers `fixer` again before it reads the ticket record (`slice-pr-next.ts:364`). The second run likely reroutes again, and only then does the exhausted path accept the ticket. Fixer-end also opens the ticket outside the arm, which makes a second caller of the ticket path beside `ticketTick`. The plan must record the reroute where the arm reads it, for example a reroute mark on the attempt that `fixerReadingOf` turns into "this head is routed `ticket`". The arm then answers `ticket` and the ticket pass stays the only opener. The plan must also add a test in which a rerouted attempt on the head makes `highArm` answer `ticket` and not `fixer`.

The slice order can land: each slice reads absent input as `unrouted` or no lines until the later slice supplies it. The "Route and person steps" tests fail before the change as claimed, because an unknown step fails the enum and the adapter skips the line.

## 3. What the change can destroy, hide or stall

**Stall: `route-next-sprint` has no named release.** The arm holds and writes no accepted status "until a person moves the head or decides". No verb or controller is given for "decides". A new head is re-reviewed and can be routed `next-sprint` again. A person has no sanctioned way to write `plot/review` `success`, because `trustedReview` checks the writer. The only way out is to close the PR. `whoseTurn` reaches a person, because `nobody` with a cause is already handled (`whose-turn.ts:21,63`). The plan must name a controller that releases the hold, such as a person's accept that writes the status or a lift, and must name its refusals.

**Wrong admission: mixed routes on one PR.** The ticket record holds one ticket per PR, keyed by PR number and not by head, and a later head is appended to `heads` (`packages/domain/src/entities/ticket-record.ts:15-44`). The admission condition reads "a `route` line routes that PR's finding `same-sprint`", and that condition does not bind the head. Two cases then give the wrong answer. (a) A verdict with one HIGH routed `ticket` and one routed `next-sprint` makes the arm hold the PR as `route-next-sprint`. The ticket-routed finding still writes a `same-sprint` route line, so the Idea pass plans the ticket and `admit` brings it into the running sprint, while the same PR waits for a person as next-sprint work. (b) A first head routed `next-sprint` and a later head routed `ticket` share one ticket whose body says `Route: next-sprint`, and admission takes it anyway. `ticketFindingsBody` must also choose one `Route:` line for mixed HIGH routes, and the plan does not say which. The plan must define the route of a ticket for each head it covers, and must make admission and the Idea pass read it. The simplest rule is that any `next-sprint` on a covered head excludes the ticket.

**Hidden stall: an Idea run that writes no plan.** The start record is "keyed by ticket" and "keeps fleetd from starting it twice". The plan does not say whether fleetd writes the record before the start, as the fixer's in-flight mark is written (`fixer-attempts.ts` schema comment, "Written BEFORE the fixer starts"). It also does not say what happens to a run that exits without a plan. A record written after the spawn double-starts after a crash or restart. A record that never expires leaves a run that ended with no plan unplanned forever, and nothing names it, because only a *refused* start is logged. The plan must write the record before the start and record the run's end. It must name a run that ended with no plan carrying `Issue: #<ticket>`, either as a bounded retry or as a `nobody` line.

**Unbound verb: `admit` does not check the plan's state.** `admitByCycle` lists five conditions, and the plan's state is not among them. Only the fleetd pass filters to Approved plans. The verb itself runs under `PLOT_UNATTENDED=1`, so any fleet agent can admit a Draft plan whose `Issue:` matches. The visible `addSprintMember` refusals are about the sprint (`packages/domain/src/transitions/sprint-member.ts:357-387`), not about the plan's phase. The plan must add a `plan-not-approved` refusal to `admitByCycle`. It must also bind "a live member" to a phase: an item that is already Delivered still has its Must line.

**Overclaim: the gate on hand-written lines.** The plan says `check-sprint-members.sh` stops a hand-written admission line. The check only refuses a line whose cited item is not a live member, so a hand-written line that cites a real member passes. The sentence must be narrowed. The gate cannot tell the controller's write from an editor's, as `plot-state-gate.sh` can with its receipt.

**Recoverable: missing or unreadable records.** A missing or unreadable verdict file reads `unrouted`, so the arm keeps today's behaviour, which is safe. A machine-local run log with no route line makes admission refuse `not-same-sprint` and makes the Idea pass start nothing, which is also safe. A torn route line is skipped (`run-log.ts` contract), with the same refusal. An unreadable ticket record already holds as `unread` (`ticket.ts:29`). In-memory `logged` sets reset on restart, which re-logs a refusal once more and is harmless. A second `admit` for a plan that is already a member must refuse by name rather than write a second member line. The plan claims "a second pass calls nothing" because of the membership read, but two passes racing between the read and the push are not addressed. `addSprintMember` should refuse an existing member line at write time, and the plan should say so.

**Unspecified: a malformed route block.** `reviewRoutes` "refuses" a verdict whose per-finding routes do not sum. The plan does not say what the arm does with that refusal. It should say explicitly that a refusal reads as `unrouted`, so today's fixer runs, and that the refusal is logged once per head.

## 4. Service to the story's goal and decisions

The plan follows `[decision-routes-first]`: it reads no shape letter. Its divergences from the story are listed and verified. It does not reach the story's goal on its own. `[question-who-approves-the-ticket-plan]` is open, and with `Plan PRs: required` a person merges every plan PR that the cycle writes, so admission waits on a person. The MEDIUM half of the motivation is also not delivered. Route lines are written only "when it acts on a step", and no arm acts on a PR whose HIGH count is 0. A MEDIUM routed `ticket` or `next-sprint` on a successful PR therefore opens no ticket and writes no route line. The 123 first-pass PRs with open MEDIUM findings, which the Motivation cites, remain unrouted except in the verdict file. The plan must either add a route-line write at review time for every finding, or state that step 1 covers HIGH findings only.

## 5. What the plan must add before its slices start

Change `reviewStatus` and `writeAccepted` so that a HIGH routed `ticket` is accepted with an unspent budget, and add a fleet test for it.

Make the reroute readable by the arm, for example as a mark on the attempt read through `fixerReadingOf`, so that the next pass answers `ticket`. Keep `ticketTick` as the only ticket opener.

Name the controller and the refusals that release `route-next-sprint`.

Define a ticket's route for each covered head and for mixed HIGH routes. Bind admission and the Idea pass to that route, with `next-sprint` excluding the ticket.

Add `plan-not-approved` to `admitByCycle`, define "live member" by phase, and make a duplicate member line refuse at write time.

Write the Idea start record before the spawn, record the run's end, and name a run that ended with no plan.

State how a malformed `Routes:` block reads, and narrow the `check-sprint-members.sh` claim.

Either write route lines for findings that no arm acts on, or scope the plan to HIGH findings. Make `sprintFindings` count one row per finding, not one per head re-review, and only for PRs of plans in this sprint.
