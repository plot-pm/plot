## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Route decision)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/route-decide` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` on the PR, per the plan's `Review: pr`

Both prerequisites merged: `feature/route-run-log-steps` (#4053) and `feature/high-arm-reads-routes` (#4067). `feature/fleetd-acts-on-routes` waits on this slice and on `feature/ticket-route-per-head` (#4065, merged). `feature/fixer-reroutes` comes after it and adds the reroute term to `acceptedReading`, so build the reading as a value with room for a third term and add no stub for it.

### What to build

A HIGH routed `next-sprint` now holds the PR as `route-next-sprint` (`highStep`, `packages/domain/src/rules/slice-pr-next.ts:384`), and nothing lets a person end that hold. `plot-ask.mjs merge` refuses a head whose `plot/review` is not `success` (`review-not-passed`), and `trustedReview` ignores a status a person writes by hand. A held PR therefore waits for a new push, and no controller exists for the person who decides. Read the plan's `## Design › Approach` items `[decision-route-decide]`, `[decision-accepted-reading]` and `[decision-arm-order]` first. The plan is canonical; this brief is orientation.

Build six things:

1. **`routeDecide`, a domain workflow.** Model it on `prHoldAt` / `prHoldLiftAt` (`packages/domain/src/workflows/pr-hold.ts`) and its ports (`PrHoldPorts`): ports in the domain, the file adapter under `packages/domain/src/adapters/`, a `RouteDecision` entity with `head`, `decision` (`accept` | `fixer`), `at` and `by`, stored at `.plot/state/route-decision/<pr>.json` under the shared state home (`packages/board/src/server/state-home.ts`). Refusals, in this order: `unattended` (before any read), `pr-not-open`, `head-moved`, `not-held`, `already-decided`, `budget-spent` (a `fixer` decision where `fixerAttemptsExhausted(attempts, 'high')`), `ticket-not-covering` (an `accept` where no ticket covers the head). A refusal writes nothing.
2. **`routeDecideAction`, a domain rule** for the Delivery tab, in the style of `amendAction` (`rules/amend-action.ts`): Accept and Send to fixer always shown, each disabled with the reason it names. A row that is not held shows both disabled with `not-held`. A held row with no covering ticket shows Accept disabled with `ticket-not-covering` and Send to fixer enabled. No component decides this; the `.tsx` only renders it.
3. **The two entries.** `plot-ask.mjs route-decide <pr> <sha> accept|fixer` (add to `packages/board/src/server/entry/main.ts` beside `pr-hold`, with an entry file like `entry/pr-hold.ts`) and `POST /api/route-decide {"pr":<pr>,"sha":"<sha>","decision":"accept|fixer"}` (route file like `pr-hold-route.ts`, registered in `server/index.ts`). A landed decision appends one `person` line `route-decide: #<pr> <decision>` through `appendPersonLine` (`entry/person-line.ts`), as `pr-hold` does; `PersonActSchema` already holds `route-decide`. A refused call appends none.
4. **The gate refusal.** Add `route-decide` to `ControllerAction`, `API_ROUTES` and the route text table in `packages/domain/src/rules/controller-gate.ts` (`:13`, `:208`, `:376`), and to its list of actions with no receipt escape (`:407`). A shell `POST /api/route-decide` is refused and names the bundle. `skills/plot/scripts/board/plot-gate.mjs` and `board-server.mjs` are generated; do not commit them.
5. **`highArm` reads an open decision** as input 1 of `[decision-arm-order]`. Add an optional `routeDecision` reading to `ArmReadings` (absent reads as no decision, so every caller that does not set it behaves as today). `accept` answers `write-status` with `why: 'ticket-accepted'` where the ticket covers the head, else `ticket`. `fixer` answers `fixer` until a fixer attempt on the head starts after the decision. A record for another head, a missing record and a closed decision read nothing; an unreadable record holds as `unread`. The check sits before the `route-next-sprint` line at `slice-pr-next.ts:384`, and update `highStep`'s TSDoc: input 1 is now read, input 2 (the reroute) stays "not yet read". `editHeldOr` stays around the answer.
6. **The accepted reading.** `reviewStatus` (`packages/domain/src/rules/ticket.ts:47`) takes `exhausted: boolean` today. Replace it with an `accepted` reading built by `acceptedReading(attempts, head, decision)`: the HIGH budget is spent, or an `accept` decision names this head. `writeAccepted` (`packages/fleet/src/shared/auto-ticket.ts:206`, called at `:285`) passes the same reading, so the arm's `write-status` and the status write never disagree. The ticket must still cover the head. Update the existing callers in `packages/domain/test/ticket.test.ts`.

### The decisions the plan settles — do not re-derive them

- **A person's `accept` needs a covering ticket; a `fixer` decision does not.** `accept` ends the hold with the findings on a ticket, so a head with no ticket would merge a known HIGH with no record of it. `fixer` sends the finding back to the loop and needs nothing on file. The ticket for a held head is opened by `feature/fleetd-acts-on-routes`'s ticket pass; this slice opens nothing.
- **`fixer` is refused on a spent budget (`budget-spent`).** Two attempts are spent across all heads (`fixerAttemptsSpent` counts every head, `rules/fixer-attempts.ts:31`). A third would be a loop the budget exists to stop. The person accepts instead.
- **A `fixer` decision closes when its attempt starts; an `accept` stays open while the head lives.** A fixer that reroutes the head to `next-sprint` again must re-hold it so the person can decide again. `already-decided` refuses only where an open decision names the head.
- **The decision is bound to the head.** The record names one head and the route refuses `head-moved` on any other. A record for another head reads nothing in the arm. A route or a decision read for one head never decides for another.
- **The record is an answer, not a verdict.** Per *Answers, never verdicts*: it stores what the person did, and the arm derives the verdict fresh on every read. Do not persist `held` or `closed`.
- **The `plot/review` status stays binary** and `trustedReview` still checks the writer. The accepted `success` is written by the same writer as today (`writeAccepted`), never by the person's call.
- **The route-decide `person` line is written by the controller**, not by fleetd, and a refused act writes none (CLAUDE.md, *Five person acts…*, now six: add `route-decide` to that paragraph's list).
- **The hold has a ticket-failure exit through Send to fixer.** When the ticket open fails (`feature/fleetd-acts-on-routes`), Accept stays disabled with `ticket-not-covering` and Send to fixer stays enabled. Do not make Accept the only exit.
- **Absent is not false.** A missing record means no decision; an unreadable one means `unread`, which holds. Read the exit code of the adapter, never its emptiness.

**One gap the plan does not close, and you must settle it in the PR.** The plan closes a `fixer` decision "when a fixer attempt on the head starts after its `at`". `FixerAttemptSchema` (`packages/domain/src/entities/fixer-attempts.ts:62`) carries no start time: `inFlight.startedAt` exists only while the attempt runs and is removed when it ends, so an ended attempt cannot be compared with `at`. Do not guess a time from the record's file mtime. The smallest honest reading is an optional `attempts` count on the decision record, the number of attempts on the head when the decision was written, so the decision is closed once the head carries more. Use that, name the added field in the PR body, and add a test that a record with no such field still decodes. If you find a better reading in the code, use it and say so. If neither works, write a `PLOT-BLOCKED` marker and ask rather than comparing against a time the record does not hold.

### Done when

The plan's `Route decision` slice `tests:` comment is the specification. Each test below fails on `origin/main` and passes with the change:

- `packages/domain/test/route-decide.test.ts` (new): a held head with a covering ticket and no decision accepts; `fixer` with budget left is admitted with no ticket; each of `unattended`, `pr-not-open`, `head-moved`, `not-held`, `already-decided`, `budget-spent` and `ticket-not-covering` refuses by name; a `fixer` decision whose attempt has started is closed and a new decision on the same head is admitted. The refusal-order test catches `unattended` running after a read.
- `packages/domain/test/slice-pr-next.test.ts`: an accept record with a covering ticket answers `write-status` `ticket-accepted`; a `fixer` record with no later attempt answers `fixer`; with a later attempt it reads as closed and the head holds `route-next-sprint` again; a record for another head keeps the hold; an unreadable record holds `unread`. The "another head" test catches a decision acting on a head it does not name.
- `packages/domain/test/ticket.test.ts`: one HIGH, a covering ticket, an accept decision for the head and budget left answers `success` (fails before: `failure`, because `exhausted` is false). A decision for another head answers `failure`. A spent budget with no ticket still answers `failure`.
- `packages/fleet/test/unit/auto-ticket.test.ts`: an accept record, budget left and a covering ticket writes `success` with no `status-not-earned` refusal (fails before: `status-not-earned`). It catches the arm and the writer disagreeing.
- `packages/board/test/unit/route-decide.test.ts` (new): a landed `accept` writes the record and one `person` line `route-decide: #<pr> accept`; a refused call writes neither; `PLOT_UNATTENDED=1` refuses before any read.
- `test/reconcile/controller-gate.test.mjs`: a shell `POST /api/route-decide` is refused and names the bundle.
- `packages/domain/test/route-decide-action.test.ts` (new): a row that is not held shows both actions disabled with `not-held`; a held row with no covering ticket shows Accept disabled with `ticket-not-covering` and Send to fixer enabled.
- One browser-level assertion is enough for the Delivery tab: the `route-next-sprint` row shows both buttons and the disabled reason. The decision itself is already asserted in the domain test above (CLAUDE.md, *Every rendered state is a domain property*).

Plus: add a changeset with `plot` or `@plot-pm/board` as the package, the description first and the `bumps:` block last, with a `plan:` line inside the block (`./scripts/check-changeset-packages.sh`). The board bundles are generated and a PR must carry no bundle diff (`scripts/check-no-bundle-diff.sh`); build locally with `pnpm build:board` to test and restore the generated paths before you push. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows. This slice needs no `.sh` change; keep it that way and ask the domain through the bundle. The domain package takes arrow functions only (`export const f = (…) => …`), factual TSDoc, and no history in comments; a new helper you write in a board file or a test is an arrow too.

Docs this slice owns: CLAUDE.md *The Master Agent Uses The Controllers* names `route-decide` and its refusals (and the controller-gate sentence that lists gated routes); `skills/plot/scripts/README.md` updates the `plot-ask.mjs` row. Run `./scripts/check-agents-md.sh --write` after the CLAUDE.md edit so the `AGENTS.md` mirror matches.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/workflows/route-decide.ts`, `rules/route-decide-action.ts`, the decision entity, port and file adapter
- `packages/domain/src/rules/slice-pr-next.ts` (`highStep`, `ArmReadings`), `rules/ticket.ts` (`reviewStatus`, `acceptedReading`), `rules/controller-gate.ts`
- `packages/fleet/src/shared/auto-ticket.ts` (`writeAccepted` and its caller only)
- `packages/board/src/server/` route, entry and `plot-ask.mjs` wiring, the Delivery tab's `route-next-sprint` row buttons
- the tests named above, CLAUDE.md and `skills/plot/scripts/README.md`, one changeset

It does not own, and a change there is out of scope:

- `packages/fleet/src/shared/auto-fixer.ts` and the verdict-to-arm wiring (`verdict: { read: 'absent' }` at `:1077`), the `route` line writer and the ticket pass's open for a `route-next-sprint` hold: `feature/fleetd-acts-on-routes`. Until it lands the hold is unreachable in production, so your arm tests supply `headRoute` by hand.
- `FixerAttemptSchema`'s `rerouted` field, `fixerReadingOf` and the reroute term of `acceptedReading`: `feature/fixer-reroutes`.
- `TicketRecordSchema`, `ticketFindingsBody` and the `routes` map: merged in #4065; use them.
- `rules/head-route.ts`, `rules/route-outcome.ts` and `rules/person-outcome.ts`: merged; use them, do not change them.
- the sprint close (`sprintFindings`): `feature/sprint-close-writes-findings`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
