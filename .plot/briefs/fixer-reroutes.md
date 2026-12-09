## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Fixer reroutes)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/fixer-reroutes` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` on the PR, per the plan's `Review: pr`

This slice waits on `feature/fleetd-acts-on-routes` (#4074, merged 2026-12-09). `feature/sprint-close-writes-findings` waits on this slice and reads the `by fixer` route lines and the `rerouted` field it adds. `feature/route-decide` (#4069) and `feature/high-arm-reads-routes` (#4067) are merged: the person decision, the `route-next-sprint` hold and the budget/person terms of `acceptedReading` exist on `main`. Read the plan's `## Design › Approach` items `[decision-reroute-is-an-outcome]`, `[decision-accepted-reading]`, `[decision-arm-order]` and `[decision-ticket-carries-its-route]` first. The plan is canonical; this brief is orientation.

### What to build

Today the fixer runs on every HIGH whatever it needs, and a fixer whose only fix lies outside the slice has two bad choices: widen the slice's diff, or push nothing and spend an attempt that records no reason. `FixerAttemptSchema` (`packages/domain/src/entities/fixer-attempts.ts`) holds the head, the finding, `inFlight`, `start` and `pushedSha`, and no outcome. Build the outcome and the three readers that act on it:

1. **The scope rule, in `.claude/agents/fixer.md` and `fixerPrompt`** (`packages/domain/src/rules/fixer-start.ts`). Where any fix on the head must change something outside the slice's `builds:` elements, or behaviour the plan's `Done when` does not name, the fixer fixes nothing on that head, writes a `PLOT-REROUTE` file in its worktree whose content is `ticket` or `next-sprint`, a colon and its reason, and ends without a commit. The rule is all or nothing per head, and the prompt says so, so the fixer does not fix half and lose the reroute. The prompt names the slice's `builds:` value. The prompt gets that value through `FixerPromptInput`; fleetd reads it through the same `planForBranch` path `review.ts` uses for the review request (`packages/domain/src/rules/plan-for-branch.ts`). A PR whose branch no plan names gives the prompt no `builds:` line and the rule stays.
2. **`rerouted` on the attempt.** Add an optional `rerouted: { route: 'ticket' | 'next-sprint', reason }` to `FixerAttemptSchema`, so a record written before the field still decodes at its version. The schema is `.strict()`, which is why the test fails before the change. Add a store operation beside `markPushed` (`FixerAttemptsStore`, its port and file adapter) that sets it once.
3. **The `PLOT-REROUTE` read at fixer-end.** `settleEnded` (`packages/fleet/src/shared/auto-fixer.ts:408`) removes the fixer's worktree through `removeOnly(dir)` and then writes `fixer-end`. Read the marker before that removal, or the file is gone. Where the marker exists and the attempt pushed no commit (`row.headSha === attempt.headSha`): set `rerouted`, write `fixer-end` with the outcome `rerouted`, and write one `route` line per HIGH key of the head, `<route> HIGH F<n> by fixer: <reason>`, through `encodeRouteOutcome` (`rules/route-outcome.ts`) with source `fixer`. The reviewer's `ticket` is written `same-sprint` in the run log; the fixer's `ticket` is written the same way. Take the HIGH keys from `reviewRoutes` over the head's verdict file (`reviewVerdictPath`), the same read the route-line writer uses. A verdict with no keys (`unrouted`) writes no `by fixer` line and the attempt still settles `rerouted`. Where the marker sits beside a pushed commit, write `fixer-end` `failed: reroute-after-commit` and set no field. A marker whose route is neither `ticket` nor `next-sprint`, or that carries no reason, writes `failed: reroute-unreadable` and sets no field. Open nothing here: `ticketTick` stays the only ticket opener.
4. **`fixerReadingOf` and `highArm` read the reroute of the current head.** `fixerReadingOf` (`rules/fixer-attempts.ts:203`) answers the newest reroute on the head carrying one, and no reroute for any other head. `FixerReading`'s `record` variant gains an optional `rerouted` answer (absent reads as none, so a caller that does not set it behaves as today). In `highStep` (`rules/slice-pr-next.ts:384`), input 2 of `[decision-arm-order]` sits after the person decision and before `headRoute`: rerouted `next-sprint` answers `hold('route-next-sprint')`; rerouted `ticket` answers `ticket`, then `write-status` with `ticket-accepted` once the ticket covers the head (reuse `ticketedStep`). Update `highStep`'s TSDoc: input 2 is now read.
5. **The reroute term of `acceptedReading`** (`rules/ticket.ts`). `AcceptedReading` gains a third term beside `budgetSpent` and `personAccepted`, true where an attempt on this head rerouted to `ticket`; `isAccepted` adds it. `writeAccepted` (`packages/fleet/src/shared/auto-ticket.ts`) passes the same reading, so the arm's `write-status` and the status write never disagree. The ticket must still cover the head.
6. **The ticket's route for a rerouted head.** `ticketTick` chooses the route of `putOnTicket` from the head's `headRoute` today (fleetd-acts-on-routes). A reroute to `ticket` on a head whose reviewer route was `next-sprint` (only reachable after a person's `fixer` decision) must write `same-sprint`, not `next-sprint`: read the reroute first, then `headRoute`, then the budget. A reroute to `next-sprint` re-holds the head and the ticket pass opens it with `next-sprint`, as it does for the reviewer's route. The reason on the ticket is the reroute's reason.

### The decisions the plan settles — do not re-derive them

- **The stop is a rule, and the marker read is the gate.** No hook can judge whether a change leaves the slice, so `fixer.md` states it and fleetd's read of `PLOT-REROUTE` decides what happens next. Add no PreToolUse hook and no diff-scope check; the plan rejected both as a second judge of a question only the fixer can answer.
- **A reroute opens nothing.** The fixer's `rerouted` field is an outcome that `highArm` reads; `ticketTick` is the only ticket opener. A second opener would race the first on the one-ticket-per-PR record (`TicketRecordSchema`).
- **An attempt is spent by starting.** A rerouted attempt still counts in `fixerAttemptsSpent` and in `highAttemptsOnHead`. That is why a `fixer` decision by a person closes when a rerouting attempt starts, and why `routeDecide` admits a second decision on a head the fixer rerouted to `next-sprint` again (`routeDecisionReading`, `rules/route-decision.ts`, compares `highAttemptsOnHead` with the record's `attempts`). Do not subtract rerouted attempts from the budget.
- **A reroute to `ticket` earns acceptance and the reviewer's `ticket` alone does not.** The fixer's reroute is the second check on the reviewer's route (`[decision-ticket-route-is-fixer-first]`); an accepted status with no fixer attempt would merge a known HIGH on one reviewer's call, kappa 0.63. The test `a reviewer route ticket with no reroute, no decision and budget left answers failure` catches an implementation that reads `headRoute` where it should read the attempt.
- **A reroute belongs to the head.** `rerouted` is read for the PR's current head only. A reroute on another head decides nothing, and a new push ends it.
- **The rule is all or nothing per head.** The fixer fixes every HIGH on the head or none. A marker beside a commit is `failed: reroute-after-commit` and sets no field, because half a fix plus a reroute would leave the arm reading a route for findings the commit already changed.
- **`by fixer` lines do not count as the reviewer's line for a key.** The route-line writer's per-key check (fleetd-acts-on-routes) already skips them; do not change it. The close reads the `by fixer` line as replacing the reviewer's route in the route column.
- **Neither outcome moves a slice's idle clock.** `route` lines are not `moved`; `fixer-end` `rerouted` is not `moved` either (`rules/slice-idle.ts`). Write the outcome word `rerouted`, never `moved`.
- **Rules carried over:** absent is not false (a missing marker means the fixer did not reroute; a marker that does not read means `failed: reroute-unreadable`, not no reroute). The domain takes readings as values and spawns nothing. Answers, never verdicts: store the reroute the fixer wrote, derive the arm's answer fresh on every read.

### Done when

The plan's `Fixer reroutes` slice `tests:` comment is the specification. Each test fails on `origin/main` and passes with the change:

- `packages/domain/test/fixer-attempts.test.ts`: an attempt with `rerouted {route: ticket, reason}` decodes, and `fixerReadingOf` on its head answers rerouted `ticket` (fails before: the strict schema refuses the field); on another head it answers no reroute. A record with no field still decodes.
- `packages/domain/test/slice-pr-next.test.ts`: a head with one attempt rerouted to `ticket` and budget left answers `ticket`, not `fixer`; with a covering ticket it answers `write-status` `ticket-accepted`; rerouted to `next-sprint` answers `hold('route-next-sprint')`; a `fixer` decision followed by an attempt that rerouted to `next-sprint` on the same head answers `hold('route-next-sprint')`, and `routeDecide` admits a second decision for that head (fails before: `already-decided`); a head routed `next-sprint` by the reviewer with a `fixer` decision whose attempt rerouted to `ticket` answers `ticket`. The last one catches the reroute being read after `headRoute`.
- `packages/domain/test/ticket.test.ts`: one HIGH, a covering ticket, one attempt rerouted to `ticket` on the head and budget left answers `success` (fails before: `failure`); the reroute on another head answers `failure`; a reviewer route `ticket` with no reroute, no decision and budget left answers `failure`.
- `packages/fleet/test/unit/auto-fixer.test.ts`: an ended fixer whose worktree holds `PLOT-REROUTE` with `ticket: changes the merge arm` and no new commit, on a head with F1 and F2 HIGH, writes `fixer-end` `rerouted`, two `by fixer` route lines, and opens no ticket; the next ticket pass opens it with the route `same-sprint` and writes `success`; a marker beside a pushed commit writes `failed: reroute-after-commit` and sets no field; an unreadable marker writes `failed: reroute-unreadable`.
- `packages/fleet/test/unit/auto-ticket.test.ts`: a head rerouted to `ticket` after a `next-sprint` reviewer route opens its ticket with `same-sprint`.
- `packages/domain/test/fixer-start.test.ts`: the prompt names the `PLOT-REROUTE` rule, its all-or-nothing scope and the slice's `builds:` value; a PR with no plan gives no `builds:` line and keeps the rule.

Plus: add a changeset with `plot` or `@plot-pm/board` as the package, the description first and the `bumps:` block last, with a `plan:` line inside the block (`./scripts/check-changeset-packages.sh`). `.claude/agents/fixer.md` is a role file: `skills/` is untouched. The board bundles are generated and a PR must carry no bundle diff (`scripts/check-no-bundle-diff.sh`); build locally with `pnpm build:board` to test and restore the generated paths before you push. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows; this slice needs no `.sh` change, and keeping it that way means the reroute read stays in TypeScript. The domain package takes arrow functions only (`export const f = (…) => …`), factual TSDoc, and no history in comments; a new helper in a fleet file or a test is an arrow too.

Docs this slice owns: the TSDoc of `FixerAttemptSchema` (the `rerouted` field) and `highStep`. If a CLAUDE.md sentence names the fixer's outcomes, update it and run `./scripts/check-agents-md.sh --write`. `.claude/agents/fixer.md` is edited in this slice and no gate refuses it for a worker on this branch; if the role gate refuses the write, write a `PLOT-BLOCKED` marker and ask rather than routing around it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/entities/fixer-attempts.ts`, `ports/` and the file adapter for the attempts store (the `rerouted` field and its setter)
- `packages/domain/src/rules/fixer-attempts.ts` (`fixerReadingOf`), `rules/slice-pr-next.ts` (`FixerReading`, `highStep`), `rules/ticket.ts` (`AcceptedReading`, `acceptedReading`, `isAccepted`), `rules/fixer-start.ts` (`fixerPrompt`, `FixerPromptInput`)
- `packages/fleet/src/shared/auto-fixer.ts` (`settleEnded`, the `by fixer` lines, the prompt's `builds:` input) and `packages/fleet/src/shared/auto-ticket.ts` (`writeAccepted` and the route choice in `ticketTick`)
- `.claude/agents/fixer.md`
- the tests named above, one changeset

It does not own, and a change there is out of scope:

- `rules/head-route.ts`, `rules/route-outcome.ts`, `rules/person-outcome.ts`, `rules/route-decision.ts`, `workflows/route-decide.ts`: merged; use them, do not change them. If `highAttemptsOnHead` must change for a rerouted attempt, report it rather than editing.
- the route-line writer and the reviewer-line check in `auto-fixer.ts` (fleetd-acts-on-routes, merged)
- `TicketRecordSchema`, `ticketFindingsBody` and the `routes` map: merged in #4065
- the sprint close (`sprintFindings`): `feature/sprint-close-writes-findings`
- `review.ts`, `review-verdict.ts` and the reviewer's request

If you find something the plan did not anticipate, report it rather than improvising outside scope.
