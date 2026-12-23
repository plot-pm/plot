## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Ticket route per head)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/ticket-route-per-head` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (PR review by the review app)

This slice has no `waits:` line and waits on nothing. `feature/fleetd-acts-on-routes` waits on it, and so does the follow-up plan `a-sprint-ticket-joins-its-sprint`. Keep the new field optional and the new parameter defaulted, so no caller breaks before fleetd supplies a route.

### What to build

A ticket records one route per head it covers. Today the ticket record keys one ticket by PR and appends each later head to `heads` (`packages/domain/src/entities/ticket-record.ts`). The record holds no route. The ticket body (`ticketFindingsBody`, `packages/domain/src/rules/ticket.ts`) carries the counts and the verdict and no route. The sprint close reads the route per head from this record (`[decision-routes-count]`, results `deferred` and `ticketed`), so the record must hold it before `feature/fleetd-acts-on-routes` writes one.

Build three things:

1. `TicketRecordSchema`'s `opened` variant gains an optional `routes` map from head SHA to `'same-sprint' | 'next-sprint'`. The schema is `.strict()`, so the field must be declared or a record that carries it reads `unreadable` and `ticketTick` opens a second ticket. A record with no `routes` decodes as before and reads no route per head. Do not bump `TICKET_RECORD_VERSION`: the field is additive and optional, and a bump makes every existing file `unreadable`.
2. `ticketFindingsBody` takes the head's route and reason and adds one line `Route: same-sprint — <reason>` or `Route: next-sprint — <reason>`, on its own line, for the head it describes. The first issue and each later head's comment then carry that head's route. A call with no route writes no `Route:` line, so the existing callers keep their output.
3. `putOnTicket` in `packages/fleet/src/shared/auto-ticket.ts` passes the route to the body and writes it into the record: in the `heads: [head]` write for a first ticket, and in the `{ ...record, heads: [...record.heads, head] }` write for a later head. The later write must spread the existing `routes` map and add the new head, never replace it, so the first head's route stays unchanged.

Where the route comes from in this slice: nothing yet supplies `next-sprint`. `putOnTicket` runs today only after a spent budget, so it passes `same-sprint` with the reason the budget gives. `feature/fleetd-acts-on-routes` later passes `next-sprint` for a `route-next-sprint` hold, and `feature/fixer-reroutes` passes `same-sprint` for a reroute to `ticket`. Take the route as a parameter of `putOnTicket` and do not derive it inside, so those slices add a caller and no branch.

### Decisions the plan settles — do not re-derive them

**The route sits per head, not per ticket.** `[decision-ticket-carries-its-route]`: a ticket whose heads have different routes keeps each route on its own head. A single `route` field on the ticket cannot say that, because the ticket is one issue per PR and later heads append as comments. The map keyed by head SHA is the shape.

**The field is optional and the version stays 1.** `TICKET_RECORD_VERSION` is a literal in the schema (`z.literal(TICKET_RECORD_VERSION)`), so a bump turns every record on disk into `unreadable`. The ticket record file's own TSDoc says why that is costly: reading a record as absent opens a second ticket for the same PR. A record written before the field reads no route for its heads, and that is a valid reading, not an error.

**The route is not derived from the verdict here.** `headRoute` belongs to `feature/reviewer-routes-findings`, and fleetd's reading of it belongs to `feature/fleetd-acts-on-routes`. This slice stores and prints a route it is handed.

**The revert path stays out.** `packages/fleet/src/shared/revert-start.ts` appends a head to the same record (`{ ...existing, heads: [...existing.heads, head] }`). It spreads the existing record, so an existing `routes` map survives that write, and it adds no route for its own head. Leave it unchanged and cover that behaviour with one assertion if it is cheap. A revert head reads no route, which is the same reading as a pre-field record.

**Carried-over rules.** Absent is not false: a head with no entry in `routes` reads no route, never `same-sprint`. A record that does not decode reads `unreadable` and never `none`. Read the exit code and the refusal, not the emptiness.

### Done when

The plan's slice line is the specification. These assertions exist because a naive implementation passes without them:

- `packages/domain/test/ticket-record-file.test.ts`: an opened record with `routes {"<h1>":"next-sprint","<h2>":"same-sprint"}` decodes and keeps both. This fails before the change because the strict schema refuses the field. A record with no `routes` decodes and reads no route per head. Add a round trip through `encodeTicketRecord` so a writer that drops the field shows.
- `packages/domain/test/ticket.test.ts`: a `next-sprint` head adds `Route: next-sprint — <reason>`, and a later `same-sprint` head's comment body says `same-sprint`. Assert that the two bodies differ only in that line, so a route written onto the wrong head shows. Assert that a call with no route writes no `Route:` line.
- `packages/fleet/test/unit/auto-ticket.test.ts`: a second head with another route appends the head and its route without changing the first head's route. This catches an implementation that rewrites the whole `routes` map from the new head alone.

Add a decode test for a `routes` value that is neither `same-sprint` nor `next-sprint`: it reads `unreadable`. Use a `z.enum`, never `z.string()`.

Plus the repo's gates. Before each push, run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. Do not run `test:e2e` locally. Add a changeset with the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh` checks it). Do not commit a rebuilt board bundle: `scripts/check-no-bundle-diff.sh` refuses it.

The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Write any new function as an arrow function (`export const f = (…) => …`) and keep TSDoc factual: what the export does, its parameters, its return, how it fails. The reasoning goes in the commit message.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit as `plot: ticket records the route of each head`.

### Scope guard

This branch owns:

- `packages/domain/src/entities/ticket-record.ts`
- `packages/domain/src/rules/ticket.ts`
- `packages/fleet/src/shared/auto-ticket.ts`
- the three test files named above, and the changeset

Other branches in flight, verified at dispatch:

- `feature/route-run-log-steps` (#4053), `feature/person-run-log-lines` (#4056), `feature/person-lines-for-desk-acts` (#4062) and `feature/reviewer-routes-findings` (#4063) hold the run-log steps, the person writers and the reviewer's routes. They touch `run-log`, the controllers and `review-verdict.ts`, not the ticket record.
- `feature/fleetd-acts-on-routes` waits on this slice and will edit `auto-ticket.ts` after it. Keep `putOnTicket`'s new parameter small and named, so that merge is a call-site change.
- `feature/high-arm-reads-routes` and `feature/fixer-reroutes` edit `reviewStatus` and `acceptedReading` in `ticket.ts`. This slice changes `ticketFindingsBody` only. Do not touch `reviewStatus`.

If you find something the plan did not anticipate, report it rather than improvising outside scope. One known drift: the plan cites `ticket.ts:47-58` for `reviewStatus`, and the file now shows it at about `:47` with a different offset. The names are right, so trust the names.
