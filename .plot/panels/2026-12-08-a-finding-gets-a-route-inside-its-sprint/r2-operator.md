Position: amend

## 1. Round-1 amendments against the plan and main

I read the plan at `80f538428` on `idea/feature-shapes-routes` and the code in that worktree; `origin/main` is `f37d68c7e`, the commit the plan cites. Every code citation I checked holds: `highStep` at `packages/domain/src/rules/slice-pr-next.ts:355-374` and `highArm` at `:376`, `reviewStatus` at `packages/domain/src/rules/ticket.ts:47-58` with the `exhausted` test at `:54`, `writeAccepted` and its `status-not-earned` refusal at `packages/fleet/src/shared/auto-ticket.ts:205-206`, the `fixerAttemptsExhausted(attempts, 'high')` call at `:274`, `review-not-passed` at `packages/domain/src/workflows/merge.ts:406`, the fixer prompt line at `packages/domain/src/rules/fixer-start.ts:87`, `reviewVerdictPath` at `packages/fleet/src/shared/auto-fixer.ts:163`, `verdict: { read: 'absent' }` at `:1077`, `reviewRequestBlock` at `packages/domain/src/rules/review-verdict.ts:98`, the `moved` filter at `packages/domain/src/rules/slice-idle.ts:96`, and `merged by hand` at `packages/board/src/server/entry/main.ts:354`.

Amendment 1 (split) holds: the Idea pass and admission moved to `docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md` on `idea/feature-shapes-admission`, and this plan has ten slices, none of them an admission slice.

Amendment 2 (every severity) holds: `[decision-every-severity-is-recorded]` writes route lines for every head with a verdict file, and `[decision-what-a-medium-route-does]` names what each MEDIUM and LOW route does (a record only, except a MEDIUM `fixer` listed beside a HIGH). The fleetd slice tests a MEDIUM-only head.

Amendment 3 (fixer first, accepted condition) holds: `[decision-ticket-route-is-fixer-first]` keeps the fixer first for `fixer` and `ticket`, and `[decision-reroute-earns-acceptance]` replaces `exhausted` with an `accepted` reading.

Amendment 4 (reroute is an outcome, one opener) holds: `rerouted` on `FixerAttemptSchema`, read by `fixerReadingOf` and `highArm`, and `ticketTick` stays the only opener.

Amendment 5 (head binding) holds: `[decision-routes-bind-to-the-head]`, with a test that a route from another head's verdict answers `fixer`.

Amendment 6 (person verb) holds in its main path: `route-decide` through `plot-ask.mjs` and `POST /api/route-decide`, refusing `unattended` first, writing a `person` line, and refused at the controller gate from a shell. Section 3 names two paths where the hold still has no exit.

Amendment 7 (which routes count) holds: `[decision-routes-count]` counts `fixed`, `ticketed` and `deferred` and reports `recorded` and `unrouted` as shares that do not count.

Amendment 8 moved with the split: the follow-up plan names `Auto-admit` off by default, the start record before the start, a named no-plan outcome, `plan-not-approved`, and a `plot-state-gate.sh` refusal of an admission line with no receipt (its lines 3, 18-24).

## 2. Slices, order and tests

The order can land: the run-log steps first, then person lines, reviewer routes and the arm, then the ticket route and fleetd's route reading, then reroutes, acceptance, `route-decide` and the close. Each slice names a test that fails before the change.

The plan's own grammar refuses one of its own lines. `[decision-route-record]` limits `<route>` to `fixer`, `same-sprint`, `next-sprint` and `drop`, and the first slice tests that "an unknown route refuses". `[decision-fixer-trigger]` and the fleetd slice write `unrouted HIGH: routes-refused`. Either `unrouted` joins the route vocabulary in slice 1 with a test, or the refusal line uses another step; as written, `routeOutcome` refuses the line fleetd writes, and the close cannot read it.

`drop` still has no writer. The reviewer's vocabulary is `fixer|ticket|next-sprint`, a HIGH `drop` refuses, and no slice writes a MEDIUM or LOW `drop`. Remove it, or name who writes it.

A verdict with no `Routes:` line is unspecified for the writer. At rollout every open PR's verdict predates the change. `[decision-every-severity-is-recorded]` writes "one route line per finding", but such findings carry no route, and only a refused `Routes:` line has a stated outcome. State what fleetd writes for an old verdict (one `unrouted` line, or nothing) and test it.

The person-line slice builds five writers and tests three. `edit-hold-lift` and `release-hold-lift` have no test that fails before the change; add one for each.

## 3. What this can destroy, hide or stall

A HIGH routed `next-sprint` whose ticket does not open stalls with no exit and no notice. `[decision-next-sprint-holds]` holds as `route-next-sprint` only "once the ticket covers the head". Until then `highArm` answers `ticket`, `ticketTick` retries each tick and logs the refusal once per PR, head and reason (`auto-ticket.ts:278-290`), and `whoseTurn` answers `fleet` for a `ticket` step (`packages/domain/src/rules/whose-turn.ts:59-69`), so no `nobody` line, no notification and no `no-actor` row appear. `route-decide` then refuses `not-held`. The only `ticket-open` line in this machine's run log (7,403 lines since 2026-11-06) is `failed: tracker-unaskable` on PR #3502, and a Bitbucket repository with no declared tracker reaches the ticket path through `trackerGitHost` or `trackerNone`, which answers `unaskable` on every operation. On today's evidence this is the common path for a `next-sprint` HIGH, not an edge. Make the hold hold from the route, before the ticket opens, with `whoseTurn` answering `nobody` with a cause such as `route-next-sprint-unticketed`, and let `route-decide fixer` act on it; `accept` can keep requiring a covering ticket.

The order of `highArm`'s reads is not stated, and one order leaves a hold with no exit. The arm now reads four things for one head: a `route-decide` record, a reroute on an attempt, the spent budget and `headRoute`. Take `route-decide fixer`: the fixer either pushes nothing or writes `PLOT-REROUTE` with `next-sprint` again. If `headRoute` or the reroute is read before the budget, the head holds as `route-next-sprint` again, and `route-decide` refuses the person's second act as `already-decided`. If the decision record is read first, it answers `fixer` again with the budget spent. Add the precedence to `[decision-route-decide]` as an ordered list, and a test for a `fixer` decision whose fixer reroutes to `next-sprint` on the same head.

The accepted status loosens one gate, and the plan states it. Today a HIGH merges with an accepted `success` only after two fixer attempts. After the change one fixer attempt that writes `PLOT-REROUTE ticket` and no commit earns it, provided a ticket covers the head. The fixer's reroute is the second check the plan names, and the `route` line and the ticket's `Route:` line record it. With the ticket path as measured above, the status stays `failure` and nothing merges, so the loosening is refused where the tracker fails.

Route-line volume is moderate in the run log and large in the sprint file. This machine holds 755 verdict files from 2026-11-06 to 2026-12-08 whose `Findings:` lines sum to 42 HIGH, 605 MEDIUM and 1,465 LOW, 2,112 findings. That is about 66 route lines a day against about 231 run-log lines a day now, an increase of about 29%, and 69% of the new lines are LOW lines that no arm reads. The run log is machine-local, so this costs nothing on the board. The `## Findings` table is tracked: sprints here run one week (`docs/sprints/2026-W49-*` to `W51-*`, Start to End five days), so a close can write up to about 460 rows before the filter to sprint plans, most of them `recorded` LOW rows. Write one row per HIGH and MEDIUM finding and one count row per PR for LOW, or state the expected row count in the plan.

`### Person touches` lists the acts that cost little and leaves out the ones that cost operator time. The writers are `approve`, the three lifts, `route-decide` and `plot-ask.mjs merge`. Answering a `PLOT-BLOCKED` question (`continue`), restarting a dead agent (`restart`), `amend`, a manual `dispatch`, `release-approve`, `repair-pr`, and taking a hold (only lifts are logged) write no `person` line. The story's goal counts the person between start and review, so the list undercounts the measure it reports. Either add `continue`, `restart`, `amend` and the three hold writes, or name the list in the close as "acts a gate or hold sees" so no reader takes it for every touch.

Machine-local inputs fail safe. A second machine with no verdict file reads `unrouted` and acts as today; a close on a machine without the run log writes `no run log on this machine`, which `[question-close-on-one-machine]` leaves open.

## 4. The story's goal and decisions

The plan serves the goal's measuring half: after it lands, every reviewed finding has a route record and the close reports which share was acted on inside the sprint. It removes no person touch by itself; it adds one (`route-decide` for each `next-sprint` HIGH) and makes the existing touches countable, which the story's delivery order asks for before the admission step. It follows `[decision-route-record]`, `[decision-fixer-trigger]` and `[decision-routes-first]`, and names its divergences in Notes.

The board impact follows the no-hidden-UI rule: the `route-next-sprint` row shows Accept and Send to fixer always, disabled with the reason `routeDecideAction` gives.

## 5. Missing before the slices start

Make a `next-sprint` HIGH visible and decidable before its ticket opens (`whoseTurn` `nobody`, `route-decide fixer` admitted).

State the precedence of the decision record, the reroute, the budget and `headRoute` in `highArm`, with the `fixer`-then-reroute test.

Put `unrouted` in the route grammar or move the refusal line, remove or give a writer to `drop`, and state what fleetd writes for a verdict with no `Routes:` line.

Bound the `## Findings` table (LOW as counts per PR) or state its expected size.

Widen the `person` writers to `continue`, `restart`, `amend` and the hold writes, or name the list as partial.

Add tests for the `edit-hold-lift` and `release-hold-lift` person lines.

Settle `[question-close-on-one-machine]` before the close slice starts; the other slices do not depend on it.
