## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: Ticket plan retry)

- **Plan (canonical):** docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md on the default branch
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/ticket-plan-retry` (base: default branch)
- **Ends as:** one PR to the default branch
- **Review of the code:** per repo convention (`Review: pr`)

Its one `waits:` prerequisite, `feature/fleetd-plans-same-sprint-tickets`, merged as #4075. `feature/cycle-admits-sprint-tickets` waits on the same slice and does not wait on this one: the two are independent, so a collision in the files below is a fact to check, not an order to assume.

### What to build

A person's way out of a `ticket-plan-missing` line. Today fleetd's ticket-plan pass (`packages/fleet/src/shared/auto-ticket-plan.ts`) settles a run that wrote no plan as `ended: 'no-plan'`, writes one `nobody` line `ticket-plan-missing`, and starts that ticket never again. The only way to unstick it is to delete `.plot/state/ticket-plans/<key>.json` by hand, and the plan forbids that (`[decision-ticket-plan-retry]`). This slice adds the controller that lets a person allow one new run, and the Delivery control that calls it.

New code:

- `packages/domain/src/rules/ticket-plan-retry.ts` — `ticketPlanRetry`, a pure rule over readings: the start record (or `'none'` / `'unreadable'`), the process-table liveness, `now`, the plan search's answer for the key, and the caller. It answers a retry with `by` and `at`, or a refusal by name. Test file `packages/domain/test/ticket-plan-retry.test.ts`.
- `ticketPlanRetryAction`, the Delivery control's facts → `{enabled, reason}`, beside `routeDecideAction` (`packages/domain/src/rules/route-decide-action.ts`), which is the model: it never hides, and it disables with the refusal's name. A fact the board did not read disables with `unread`.
- A controller in `packages/board/src/server/entry/` plus `plot-ask.mjs ticket-plan-retry <key> [--who <name>]` (wire it in `entry/main.ts` beside `pr-hold`, `:531`) and `POST /api/ticket-plan-retry {"key":"<key>"}` (a route file beside `pr-hold-route.ts`, registered in `server/index.ts` beside `:336`). The refusal status mapping follows `prHoldStatus`: 403 `unattended`, 500 `unaskable`, 409 for every other refusal.
- The gate: `packages/domain/src/rules/controller-gate.ts` (the `ControllerAction` union at `:13`, `API_ROUTES` at `:208`, the route table at `:376`) and `packages/board/src/server/entry/gate.ts` (`:1125`, `:1187`) gain `ticket-plan-retry`, with no receipt escape and a refusal that names `plot-ask.mjs ticket-plan-retry`. `pr-hold` is the model for all of it.
- The Delivery row: a `ticket-plan-missing` `no-actor` row shows Retry. See the third disagreement below before you draw it.

### Decisions the plan settles — do not re-derive them

- **The refusals and their order are `unattended` first, before anything is read, then `no-record`, `run-in-flight`, `plan-exists`.** `unattended` before any read is what `PLOT_UNATTENDED=1` callers (every fleet agent) must hit; a test asserts the record store is not called.
- **A retry is a mark on the record, written through the existing store** (`ticketPlanRecordFile`, `packages/domain/src/adapters/ticket-plan-record/`). The mark is `retry: {by, at}`; the schema already carries it (`entities/ticket-plan-record.ts`, `.strict()`). Change no schema field: `TICKET_PLAN_RECORD_VERSION` is 1 and a changed shape strands every record on disk as `unreadable`, which `ticketPlanRun` reads as `held`.
- **The pass already honours the mark.** `ticketPlanRun` reads a settled record that carries `retry` as `retry-allowed`, and the pass starts on it (`auto-ticket-plan.ts`, the `run.run === 'retry-allowed'` branch), after a plan search that settles `plan-written` instead where a plan has appeared. Do not touch the pass.
- **No person deletes a state file by hand.** Nothing in this slice removes a record.
- **A missing record is `no-record`, an unreadable one is not.** Absent is not false: an unreadable record means a second start could write a second plan for one ticket. Refuse it as `unaskable`, never as `no-record`, and never write over it.
- **The plan search is the one `[decision-plan-search]` defines**, over `origin/<default>`, each `origin/idea/*` ref and the heads of open PRs, matched through `planOfIssue`. A search that cannot read a ref, a listing, a blob or the PR index answers `unaskable`: an unread ref is not proof that no plan exists. Measured on `origin/main` at `fff5c534b`: that search is `searchPlans` in `auto-ticket-plan.ts:151`, module-private, with a `world` parameter.

### Three places where the plan and the code disagree

Measured on `origin/main` at `fff5c534b`. Report each in the PR body. The first two have a recommendation, so follow it and say so.

1. **The plan says the mark "clears `ended` and `start`". Do not clear them.** `ticketPlanRun` (`rules/ticket-plan-run.ts`) reads `retry-allowed` only for a record that is settled (`ended` or `start` present) AND carries `retry`. A record with `ended` cleared and a dead pid reads `ended` with `settled: null`, which the pass settles from the plan search as `no-plan` again with no start. A record with `start: 'lost'` cleared and no pid reads `lost` or `in-flight`. Either way no run starts, and the test the plan names ("the next fleetd pass starts one run") fails. **Recommendation:** keep `ended`/`start` and add `retry`. The pass's start writes a fresh record (`{v, ticket, pr, head, at}`, no `retry`), so the mark spends itself. Write one test through `ticketPlanRun` itself — the written record reads `retry-allowed` — and one fleet-side test that the next pass starts one run. Say in the PR that the plan's sentence needs an amendment; do not edit the plan.
2. **`plan-exists` needs the plan search, which only the fleet package has.** `packages/board/src/server` already imports `@plot-pm/fleet/shared/...` (`amend.ts:8`, `board-run.ts:1`), so the board may call it. **Recommendation:** export a thin function from `auto-ticket-plan.ts` that answers "does a plan name this ticket", `null` where the search is unread, built over the same `searchPlans` and the same default `world`; do not copy the search. Layering rule: the domain rule takes the answer as a value and spawns nothing; the controller reads it.
3. **A `ticket-plan-missing` row would read "Repair the fixer".** `noActorDo` (`rules/delivery-row-form.ts:317`) maps every cause it does not know to `Repair the fixer` with the consequence `fixer refused: ticket-plan-missing`. That is wrong for this cause: no fixer ran. Add a case for `ticket-plan-missing` with verb `Retry` and a consequence of your own wording (the ticket and "no plan was written"). Then follow how `routeDecideRowFacts` and `RouteDecideControl.tsx` get a row its facts, because Retry needs the ticket key, and the row has the PR: the key lives in `.plot/state/tickets/<pr>.json`. A key the board cannot read disables Retry with `unread`; it does not hide it.

### Rules carried over unchanged

- **Always show the control; disable it with the missing criterion, never hide it** (memory: no hidden UI). Retry is shown on every `ticket-plan-missing` row, also while a run lives (`run-in-flight`).
- **Every rendered state is a domain property.** `ticketPlanRetryAction` is asserted in a unit test; the browser test only proves the button shows what the domain said.
- **A refusal does nothing.** A refused retry writes no record and no run-log line. `retry` records who and when and holds no verdict.
- **The index never says no, and a failed read is not an answer.** The same reasoning as the search above.
- **Content stays in its box** (memory): the new Retry label and its reason chip must fit at 375 px.

### Done when

The plan's slice `tests:` line is the specification. Lifted assertions, each of which a naive implementation passes without:

- **`unattended` refuses before the record is read.** A rule that checks the record first passes the refusal list and still reads state for a fleet agent.
- **A retry leaves the record settled and adds `retry`, and `ticketPlanRun` reads it `retry-allowed`.** This catches the plan's own wording (disagreement 1): an implementation that clears `ended` passes a test of the written record and starts nothing.
- **The next fleetd pass after a retry starts exactly one run, and the pass after that starts none.** The second half catches a mark that is not spent.
- **A live pid refuses `run-in-flight`; a record with no pid younger than 10 minutes refuses `run-in-flight`.** The second catches a rule that tests only the pid.
- **A found plan refuses `plan-exists`, and a failed search refuses `unaskable` rather than allowing the retry.** The second catches a search whose failure reads as "no plan".
- **An unreadable record refuses `unaskable` and writes nothing.**
- **`ticketPlanRetryAction` returns the same reason the controller would refuse with**, for each of the five refusals.
- **A shell `curl` of `POST /api/ticket-plan-retry` is refused and names `plot-ask.mjs ticket-plan-retry`; the bundle itself passes the gate.**

Plus: a changeset naming the package (`plot` or `@plot-pm/board`, nothing else; `scripts/check-changeset-packages.sh`) with the description first, the `bumps:` block last, and a `plan:` line naming this plan. Add the controller's paragraph to CLAUDE.md, *The Master Agent Uses The Controllers* — the `ticket-plan-retry` controller and its refusals; the `admit` sentence belongs to the next slice — then run `./scripts/check-agents-md.sh --write` and commit the regenerated `AGENTS.md`. Add the controller's row to `skills/plot/scripts/README.md` if the new entry is a script there. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell change. If one appears, pay for it in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle.

New functions are arrows, in the domain package and in every file you write in this slice. The CI spawn ratchet counts direct `spawn` and `execFile` in `*.ts` under `packages/` outside `adapters/`, and fails when the number grows: add none. Do not commit a rebuilt `plot-ask.mjs` or any other generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/ticket-plan-retry.ts` and its test; `ticketPlanRetryAction`; `noActorDo`'s `ticket-plan-missing` case; the controller, route, `plot-ask.mjs` wiring and the gate arm; the Retry control and its facts; one exported reader in `auto-ticket-plan.ts`; the CLAUDE.md paragraph and the regenerated `AGENTS.md`.

It does not own the pass's logic in `auto-ticket-plan.ts` (the exported reader only), `ticketPlanRun`, the record schema, or anything under `admit` / `plot-sprint-member`. In flight beside it: `feature/cycle-admits-sprint-tickets` (domain `admitByCycle`, `plot-sprint-member.mjs`; it edits CLAUDE.md in the same section, so expect a text conflict there at merge and keep both paragraphs). The earlier slices of this plan (#4068, #4075) are merged.

If you find something the plan did not anticipate, report it rather than improvising outside scope. Report one thing even though it needs no code: after a retry whose run also writes no plan, `recordMissing` finds the first run's `nobody` episode already in the run log (same branch, head and cause) and writes no second line, so a person gets no second notification. The row stays, because the line persists. That is the pass's `once` rule; leave it and name it in the PR.
