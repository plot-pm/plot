## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: fleetd routes)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/fleetd-acts-on-routes` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` on the PR, per the plan's `Review: pr`

Both prerequisites merged: `feature/route-decide` (#4069) and `feature/ticket-route-per-head` (#4065). `feature/fixer-reroutes` waits on this slice and edits the same `auto-fixer.ts` and `auto-ticket.ts`, so keep your edits to the seams named below. `feature/sprint-close-writes-findings` waits on `feature/fixer-reroutes` and reads the `route` lines this slice writes.

### What to build

Every rule for routes exists on `main` and no process reads them. `highArm` answers `hold('route-next-sprint')` for a `next-sprint` head route and reads an open person decision, and the ticket record and the ticket body carry a route per head. But fleetd hands the arm `verdict: { read: 'absent' }` (`packages/fleet/src/shared/auto-fixer.ts:1077`), so `headRoute` is never set and the hold is unreachable in production. No `route` line is written either: this machine's run log holds 0 `route` lines. Read the plan's `## Design › Approach`, items `[decision-every-severity-is-recorded]`, `[decision-next-sprint-holds]`, `[decision-routes-bind-to-the-head]` and `[decision-arm-order]` first. The plan is canonical; this brief is orientation.

Build four things:

1. **The fixer and ticket passes read the current head's route.** For each open row, read the verdict file at `reviewVerdictPath(repoRoot, pr, row.headSha)` (head-bound), run `reviewRoutes` and then `headRoute`, and pass the answer as `headRoute` in the arm readings of both `fixerTick` and `ticketTick`. A missing file, an `unrouted` verdict and a `refused` one all read `unrouted`. Put the read in one function that both passes call, so the two never disagree on a head. `readFixerPass` builds the shared readings with `verdict: { read: 'absent' }`; the route is per row, so it goes where each tick builds `slicePrNext`'s input (`...(editHolds === undefined ? {} : …)` is the pattern), not into the shared readings.
2. **The fixer pass reads the person decision, and starts the fixer with the routed findings.** `fixerTick` passes no `routeDecision` today (0 references in `auto-fixer.ts`); `ticketTick` does, through `routeDecisionReading(decision, head, attempts)`. Without the same read in the fixer pass, a person's Send to fixer is written and never acted on, because the decision's `fixer` answer lives in the arm and only the fixer pass starts a fixer. Add the read to the fixer pass the way `ticketTick` does it (`world.routeDecisions`, default `routeDecisionFile(stateHome)`). When `startFixer` builds a HIGH evidence, pass `routed` from `reviewRoutes` of the same verdict text, so `fixerPrompt` names each HIGH's key, route and reason and each MEDIUM routed `fixer` (`FixerEvidence.routed` exists since #4067).
3. **The ticket pass opens the ticket for a `route-next-sprint` hold.** `ticketTick` acts today on a `ticket` step and on `write-status` with `ticket-accepted`. Add the hold: where the step is `hold` with the reason `route-next-sprint` and the ticket does not cover the head, call `putOnTicket` with the route `next-sprint` and the route line's reason; where a ticket covers the head, do nothing. The tick returns the step with `acted` as for a `ticket` step, and writes the `ticket-open` line once per PR, head and outcome, as it does. A `ticket` step still passes `BUDGET_SPENT_ROUTE` (`same-sprint`, "the fixer budget is spent"). **A `ticket` step on a head whose `headRoute` is `next-sprint` can only follow a person's `accept`: it needs the route `next-sprint`, not `same-sprint`**, so choose the route from the head's `headRoute`, not from the step alone. A failed open leaves the hold: the fixer pass writes the one `nobody` line `route-next-sprint` through its existing `nobodyEpisodesOf` path (`auto-fixer.ts:613`), and `whoseTurn` already answers `nobody` for the reason.
4. **A new writer appends one reviewer `route` line per finding key.** A new file under `packages/fleet/src/shared/` (suggested: `route-lines.ts`) with a pass that auto-writes calls after the ticket pass. Input: the PR index's OPEN rows and its MERGED rows whose `mergedAt` is within 24 hours of the pass's `now`. The OPEN rows alone are not enough: `readFixerPass` filters to `state === 'OPEN'`, so read the store rows yourself. For each row with a verdict file for its head, read the run log once (`runLogOf(opts).read()`), and for each finding key with no reviewer `route` line for that PR, head and key, append one line: step `route`, `plan` from `planNameOf(opts, row.head)`, `branch` the head branch, `pr`, `head`, `at` from `now`, and the outcome from `encodeRouteOutcome({ route, severity, key, source: 'reviewer', reason })`. The reviewer's `ticket` is written `same-sprint`. A `by fixer` line does not count as the reviewer's line: filter on the decoded `source`.

### The decisions the plan settles — do not re-derive them

- **A line per key, and the check is per key.** A crash after the first of three appends leaves two keys without a line; the next pass writes those two. A check per PR or per head would write nothing for them. The test `a run log holding the F1 line gets only the F2 line` fails if the check is per head. A restart reads the same run log, so it writes none (`a pass after a restart with the same run log`).
- **The `unrouted` line is key-free and written once per PR and head.** A verdict with no `Routes:` line writes `unrouted <worst severity>: no-routes-line`; a refused one writes `unrouted <worst severity>: routes-refused`. The worst severity is the highest the `Findings:` line counts. A verdict that counts no finding writes nothing. `encodeRouteOutcome` refuses an `unrouted` line that carries a key, so the writer cannot add one by mistake. Where `reviewVerdict` itself refuses the `Findings:` line, no severity can be named: write nothing and say so in the PR. The plan states no line for that case.
- **The `route-next-sprint` hold comes before the budget and before any ticket.** `highArm` already orders its inputs: open person decision, `next-sprint` route, spent budget, fixer. This slice only supplies the inputs. The test `a verdict with F1 HIGH routed next-sprint starts no fixer and spends no attempt` fails before the change because the verdict is never read.
- **A route belongs to the head whose verdict wrote it.** Read the file for `row.headSha` and for no other head. A route read from an older head's file decides nothing for the new head; the new head with no verdict reads `unrouted` and the fixer starts as today.
- **A `ticket` route starts the fixer first** (`[decision-ticket-route-is-fixer-first]`). `headRoute` answers `ticket` and `fixer` the same way in the arm; `fixerPrompt` names the route so the fixer expects it. Add no ticket branch for the reviewer's route.
- **The ticket pass stays the only ticket opener**, and a hold opens a ticket on the first pass, before any fixer attempt. A MEDIUM routed `ticket` or `next-sprint` opens nothing (`[decision-what-a-medium-route-does]`): the writer records it and no arm acts.
- **The route lines of a MEDIUM-only PR are the point of the writer.** 123 of 258 first-pass merges carried open MEDIUM findings and have no HIGH, so `highStep` answers `none('no-high')` and no arm touches them. The writer reads rows, not arm steps, for that reason. A PR merged 30 hours ago gets none; the close reads its verdict file instead.
- **No decision reads a `route` line.** The writer reads them to avoid duplicates, and the sprint close reads them later. `highArm` reads the verdict file and never the run log. Do not read a `route` line anywhere else.
- **The run log is one read per pass, not one per PR.** It holds about 7,400 lines on this machine. Read it once, index the reviewer lines by `pr:head:key`, and write against the index. Append lines in file order and update the index as you append.
- **Absent is not false; read the exit code, not the emptiness.** A verdict file that cannot be read gives no route lines and no `unrouted` line; it never gives `unrouted`. `readVerdictFile` answers `null` for an unreadable file, and the pass skips that PR.

### Done when

The plan's `fleetd routes` slice `tests:` comment is the specification. Each test below fails on `origin/main` and passes with the change:

- `packages/fleet/test/unit/auto-fixer.test.ts`:
  - A verdict with F1 HIGH routed `next-sprint` starts no fixer and spends no attempt. It catches the fixer pass still handing the arm no route.
  - A verdict with F1 HIGH and F2 MEDIUM routed `fixer` starts one fixer, the prompt names both keys, and the run log gains the two `route` lines through the new writer.
  - A person's `fixer` decision for a held head starts the fixer. It catches the missing decision read in the fixer pass.
- `packages/fleet/test/unit/route-lines.test.ts` (new):
  - A PR whose head verdict counts MEDIUM 2 and HIGH 0 gets two lines with that head and keys F1 and F2.
  - A run log holding the F1 line gets only the F2 line. A second pass, and a pass after a restart on the same run log, write none.
  - A `by fixer` line for F1 does not stop the reviewer's F1 line.
  - A MEDIUM-only PR merged 2 hours ago with no lines gets its lines; one merged 30 hours ago gets none.
  - A new head writes its own lines.
  - A verdict with no `Routes:` line counting MEDIUM 1 writes one `unrouted MEDIUM: no-routes-line` line, once.
  - A refused `Routes:` block counting HIGH 0, LOW 3 writes `unrouted LOW: routes-refused`.
  - A verdict counting no finding writes nothing.
  - A reviewer `ticket` finding is written `same-sprint`.
- `packages/fleet/test/unit/auto-ticket.test.ts`:
  - A head held `route-next-sprint` opens a ticket whose body carries the `Route: next-sprint` line and records the route `next-sprint` for the head, and writes no accepted status.
  - A failed open leaves the hold, logs one `ticket-open` `failed` line, and the fixer pass writes one `nobody` line with the cause `route-next-sprint`.
  - A person's `accept` on a held head with no ticket opens the ticket with the route `next-sprint`, not `same-sprint`.

Plus: add a changeset with `plot` or `@plot-pm/board` as the package, the description first and the `bumps:` block last, with a `plan:` line inside the block (`./scripts/check-changeset-packages.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` grows. This slice touches no `.sh` file, so none is expected to move. The change is in `packages/fleet/src/shared/` and the bundle that holds it is generated: commit no bundle (`scripts/check-no-bundle-diff.sh`). New code is arrow functions, with factual TSDoc and no history in comments. `scripts/check-*` for spawn sites count `spawn`/`execFile` under `packages/`: the new writer reaches the world through `runLogOf`, `planNameOf` and the PR index readers and adds none.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/fleet/src/shared/auto-fixer.ts` (the route and decision reads, the `routed` evidence), `auto-ticket.ts` (the hold's ticket open and the route choice), the new route-lines writer, and `auto-writes.ts` (one call)
- the tests named above under `packages/fleet/test/unit/`
- one changeset

It does not own, and a change there is out of scope:

- `highArm`, `highStep`, `whoseTurn`, `fixerPrompt`, `routeDecide`, `reviewStatus` and `acceptedReading` in `packages/domain`: merged in #4067 and #4069. Use them. If one of them cannot answer what the passes need, report it.
- `FixerAttemptSchema`, `fixerReadingOf`, the `PLOT-REROUTE` read in `settleEnded` and any `by fixer` line: `feature/fixer-reroutes`. The writer only filters on `source`.
- `## Findings`, `### Person touches` and the sprint close: `feature/sprint-close-writes-findings`, which also waits on `[question-close-on-one-machine]`.
- The board's rows, `routeDecideAction` and the Accept and Send to fixer controls: merged in #4069.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
