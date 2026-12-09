## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Arm reads routes)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/high-arm-reads-routes` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` on the PR, per the plan's `Review: pr`

This slice waited on `feature/reviewer-routes-findings`. That slice merged as PR #4063, so `reviewRoutes` and `headRoute` (`packages/domain/src/rules/head-route.ts`) exist on `main`. `feature/route-decide` waits on this slice and edits the same `highArm` and `slice-pr-next.test.ts`, so it rebases onto this one. `feature/ticket-route-per-head` (PR #4065) touches the ticket record, `ticket.ts` and `auto-ticket.ts`, and not these files.

### What to build

A reviewer that routes a HIGH to `next-sprint` has no effect today. `highStep` (`packages/domain/src/rules/slice-pr-next.ts:354`) reads no route: it starts the fixer for every HIGH, and once `fixer.highExhausted` is true it writes an accepted `success` where a ticket covers the head. A HIGH that the reviewer sent to the next sprint therefore either burns two fixer attempts or, with the budget spent, merges. Read the plan's `## Design › Approach`, items `[decision-next-sprint-holds]`, `[decision-arm-order]` and `[decision-ticket-route-is-fixer-first]` first. The plan is canonical; this brief is orientation.

Build four things:

1. **`highArm` reads the head's route.** Add an optional `headRoute?: HeadRoute` field to `ArmReadings` (type from `rules/head-route.ts`). Absent reads as `unrouted`, so every caller that does not set it behaves as today. This slice sets it in no caller: fleetd passes `verdict: { read: 'absent' }` today (`packages/fleet/src/shared/auto-fixer.ts:1077`) and `feature/fleetd-acts-on-routes` wires the verdict's routes into the readings. Insert the new check in `highStep` after the `trusted !== 'failure' || row.plotReviewSha !== row.headSha` test and before `if (!fixer.highExhausted)`: where `headRoute` is `next-sprint`, answer `hold('route-next-sprint')`. Add `'route-next-sprint'` to `HoldReason`. The existing `unread` guards at the top of `highStep` stay first. The `editHeldOr` wrapper stays around the answer.
2. **The arm order is written down, with the two absent terms named.** `[decision-arm-order]` lists five inputs: an open person decision, a fixer reroute on the head, the `next-sprint` route, the spent budget, then the fixer. Steps 1 and 2 land in `feature/route-decide` and `feature/fixer-reroutes`. State the full order in `highStep`'s TSDoc and mark those two as not yet read. Do not add stubs for them.
3. **`whoseTurn` answers `nobody` for `route-next-sprint`.** `SPENT_HOLDS` (`rules/whose-turn.ts:24`) is documented as "hold reasons whose budget is spent", which this reason is not. Add the reason through a second set or reword the docstring, and keep the `whoseTurn` TSDoc list of `nobody` answers true. The cause in the answer is `route-next-sprint`.
4. **`fixerPrompt` names the routed findings.** `FixerEvidence`'s `high` variant (`rules/fixer-start.ts`) gains an optional list of `RoutedFinding` (`rules/review-verdict.ts:276`: `key`, `severity`, `route`, `reason`). Where it is present, the prompt lists each HIGH with its key, route and reason, and each MEDIUM routed `fixer`, and never a LOW. Where it is absent, the prompt is byte-identical to today's. Do not build the list in `auto-fixer.ts` in this slice beyond what the caller needs to compile: reading the verdict into the list belongs to `feature/fleetd-acts-on-routes`.

### The decisions the plan settles — do not re-derive them

- **The `next-sprint` check sits before the budget check.** After two fixer attempts `highExhausted` is true, and a ticket that covers the head makes `highStep` answer `write-status` `success`. A check placed after that line never runs on such a head, and the PR merges a HIGH that the reviewer sent to the next sprint. The test `the same with a spent budget and a ticket covering the head answers hold route-next-sprint, not write-status` fails if the order is wrong.
- **A `ticket` route starts the fixer first.** `[decision-ticket-route-is-fixer-first]`: the ticket path ran once on this machine and failed (one `ticket-open` line in 7,398, `failed: tracker-unaskable`, 0 ticket records). A `ticket` route with no fixer attempt would merge a known HIGH on one reviewer's call at kappa 0.63. So `headRoute` `ticket`, `fixer` and `unrouted` all answer `fixer` while the budget is unspent. Do not add a `ticket` branch to the arm for the reviewer's route.
- **`headRoute` binds to one head.** The reading holds the route of the PR's current head only. The test `a next-sprint route read from another head's verdict answers fixer` is about the caller, which must not pass another head's route. Because `ArmReadings` carries no head for the route, the TSDoc on the new field says the caller passes the current head's route only.
- **The hold needs no ticket.** `hold('route-next-sprint')` answers on the first pass, before any ticket opens. The ticket pass that opens the ticket for that hold is `feature/fleetd-acts-on-routes`. This slice opens nothing.
- **The `plot/review` status stays binary.** `review.ts` writes `failure` where the verdict counts a HIGH. The hold rides on that `failure`, so the merge arm and the status contract do not change.
- **The index never says no, and absent is not false.** An absent `headRoute` reads `unrouted`, never `fixer` by decision. An `unread` hold keeps winning over a route.
- **No shape letter is read** (`[decision-routes-first]`). The arm reads the route and nothing else about the finding.

### Done when

The plan's `Arm reads routes` slice `tests:` comment is the specification. Each test below fails on `origin/main` and passes with the change:

- `packages/domain/test/slice-pr-next.test.ts`:
  - A HIGH with route `next-sprint` and an unspent budget answers `hold` `route-next-sprint` with no ticket record. It catches a fixer start on a head that is already routed away.
  - The same with a spent budget and a ticket covering the head answers `hold` `route-next-sprint` and not `write-status`. It catches the budget check running first.
  - Route `ticket` with an unspent budget answers `fixer`; route `fixer` answers `fixer`; `unrouted` and an absent `headRoute` answer `fixer` as today. These pass before the change and pin the three routes that must not move.
  - An `edit-held` branch with a `next-sprint` route still answers `edit-held`.
  - A row whose `plotReviewSha` is not the head answers `none('no-high')` whatever the route says. It catches a route acting on a stale failure.
- `packages/domain/test/fixer-start.test.ts`:
  - A prompt for `F1` HIGH routed `ticket` names `F1`, the route and its reason.
  - A MEDIUM routed `fixer` is listed, and a LOW is not.
  - A prompt built with no routed list equals the prompt of today, byte for byte (compare with the existing fixture or expected text).
- `packages/domain/test/whose-turn.test.ts`: a `route-next-sprint` hold answers `nobody` with that cause. It fails before: the answer is `fleet`.

Plus: add a changeset with `plot` or `@plot-pm/board` as the package, the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh`); name the plan on a `plan:` line inside the block. The slice changes domain rules only, so the board bundle needs no commit (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows. This slice touches no `.sh` file, so none is expected to move. The domain package takes arrow functions only (`export const f = (…) => …`), factual TSDoc, and no history in comments.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/slice-pr-next.ts`, `rules/whose-turn.ts`, `rules/fixer-start.ts`
- the tests named above under `packages/domain/test/`
- one changeset

It does not own, and a change there is out of scope:

- `packages/fleet/src/shared/auto-fixer.ts` and `auto-ticket.ts`: `feature/fleetd-acts-on-routes` (waits on `feature/route-decide` and `feature/ticket-route-per-head`) wires the verdict's routes into the readings.
- `FixerAttemptSchema`, `fixerReadingOf` and the reroute term: `feature/fixer-reroutes`.
- `routeDecide`, the decision record and `reviewStatus`'s `accepted` reading: `feature/route-decide`.
- `ticket.ts`, `TicketRecordSchema` and `ticketFindingsBody`: `feature/ticket-route-per-head` (PR #4065, open).
- `rules/review-verdict.ts` and `rules/head-route.ts`: merged in #4063; use them, do not change them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
