## Implementation brief — a-cycle-plan-is-questioned-before-it-joins (slice: ticket plan routes to a person)

- **Plan (canonical):** `docs/plans/2026-12-08-a-cycle-plan-is-questioned-before-it-joins.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4047 merged
- **Branch:** `feature/a-ticket-plan-routes-to-a-person` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review on)

This is the last slice of the plan. Every `waits:` branch has merged: `feature/route-run-log-steps` (`routeOutcome`), `feature/sprint-close-writes-findings` (`sprintFindings`), `feature/fleetd-runs-admission` (#4092, the admission pass), `feature/fleetd-questions-the-plans-it-writes` (#4087, the shape-round record and pass) and `feature/a-ticket-plan-without-a-juror-takes-the-person-arm` (#4078, `fleetdWroteOf`, `jurorAbsentOwed`, the `shape-juror-absent` cause). Nothing waits on this slice.

### What to build

A Draft ticket plan that only a person can approve is invisible to the sprint close today. #4078 makes the approval refuse it and #4087 starts its blind round, but nothing records that the plan waits for a person, and the close counts findings only. Add two things.

1. **A shape `route` line, written by fleetd.** With `Auto-admit` on and `Shape gates` not `off`, for each Draft plan whose `Issue:` names a ticket in a ticket record, ask `approvalArm` / `personCause` (`packages/domain/src/rules/approval-arm.ts`, `person-cause.ts`) with the plan PR head's shape reading. Where the arm answers `person` for a shape cause (`shape-disagree`, `shape-o`, `shape-juror-absent`), or `approve` would refuse `shape-h`, append one `route` line through `encodeRouteOutcome` (`rules/route-outcome.ts`): `next-sprint <severity>: shape-disagreement — a person approves the plan`, `shape-o — a person approves the plan`, `shape-juror-absent — the shape round ended with no juror letter` or `shape-h — split into separate plans`. The line carries the plan PR's number, that PR's head SHA and the plan's path, not the finding's. The causes follow the level: `shape-h` from `on`, `shape-disagreement` and `shape-juror-absent` from `disagree`, `shape-o` from `all`.
2. **A close group for them.** `sprintFindings` (`rules/sprint-findings.ts`) reads a `route` line whose reason starts `shape-` as a ticket plan waiting for a person and never as a finding. It gives the line no result, adds it to none of `fixed`, `ticketed`, `deferred`, `recorded`, `unrouted`, and the close writes the lines as a row group "Ticket plans waiting for a person" under `## Findings`: one row per plan with PR, head and causes, and a row whose plan reached Approved inside the sprint's dates is marked approved by a person.

Build on `packages/fleet/src/shared/auto-admit.ts` (`runAutoAdmitPass`, its `AdmitWorld`, `runLogOf`, the `once`/`logged` notes) and do not copy it. The existing pass returns early when no admission candidate exists, so the route step cannot hang off the candidate list: it reads the Draft plans with a ticket record itself, and runs whether or not `admit` has a candidate. Wiring stays in `auto-writes.ts` beside the admission pass.

### Settled decisions — do not re-derive

- **The line carries the plan PR, not the finding's PR.** A line with the finding's PR and head would give that finding a second route; one with the plan PR is never read as a finding because a Draft ticket plan is no sprint member (`[decision-route-names-the-plan-pr]`, `[decision-routes-count]` of #4042). The finding keeps its own `same-sprint` line from the admission pass.
- **`shape-juror-absent` waits for the round.** Write it only where the plan's `.plot/state/shape-rounds/<plan basename>.json` for the CURRENT head reads `start: 'no-command'`, or reads `ended` and the head still has no juror letter. A started, unended round writes nothing for that cause, or a plan that waits only for its juror counts as a deferral (round-2 panel, factory-fit). A record for an older head does not count; a missing or unreadable record writes nothing (absent is not false; the index never says no).
- **"Once" is the run log, not memory.** One line per plan PR, head and cause: read the run log (`runLogOf(opts).read()`) and write nothing where the same line exists, so a daemon restart writes no second one. A new head with the same cause writes one more. This is the guard `admitRefusalsOf` gives the refusal lines; add the matching reader for route lines in the domain, with its own unit test, and do not hold the set in the pass.
- **No lifecycle decision reads the line.** `admitByCycle` (`rules/admit-by-cycle.ts`) reads no shape and no `route` line. A person's approval of the plan admits it as it admits any approved ticket plan. Add the test that proves it (author V, juror O, a shape line beside the finding's `same-sprint` line: admitted). Do not add a shape read to the admission rule.
- **Severity.** Take the severity of the finding's `same-sprint` route line on the ticket's first covered head. This is `[question-route-severity]`, still open on the plan; do not wait for it. Name the choice in the PR description so the reviewer can answer it.
- **No arm for `Auto-admit` off or `Shape gates: off`.** Both write nothing.
- **A route line is not a finding result.** The two tests that catch the obvious bug: a finding with a covering ticket beside a shape line on the ticket plan's PR gives the finding exactly one result and one "Ticket plans waiting for a person" row. A result per line, or none for the finding, is the failure.

Carried over unchanged from related work: absent is not false; read exit codes and decoded records, not emptiness; an unreadable ticket record, plan read or run log logs once and writes nothing, as the admission pass already does.

### Done when

The plan's `tests:` list for this slice is the specification:

- `packages/fleet/test/unit/auto-admit.test.ts`: a Draft ticket plan with author V and juror O under `disagree` gets one line "next-sprint HIGH: shape-disagreement — a person approves the plan" with the plan PR's number and head (fails before: no line); a second pass on the same head writes nothing; a new head writes one more; juror H under `on` writes `shape-h`; a fleetd-written plan whose round is started and not ended writes nothing (catches writing on the same pass the round starts); the same plan after the round ended with no juror letter writes `shape-juror-absent`; an absent `Interrogate command` writes `shape-juror-absent`; an agreed V plan writes nothing; `Auto-admit` off and `Shape gates` off each write nothing.
- `packages/domain/test/sprint-findings.test.ts`: the finding-plus-shape-line case above gives the finding one result, `ticketed`, and one row under "Ticket plans waiting for a person"; the shape line adds to no share.
- `packages/domain/test/admit-by-cycle.test.ts`: the person-approved ticket plan with a shape line is admitted.

Plus: the reviewer and fixer charters cite the shape tests (plan slice text; find them with `git grep -n "charter"` under `skills/` and `.plot/` and edit only where they name the finding tests); the fleet settings documentation names the shape route under `Auto-admit`; a changeset (description first, `bumps:` block last). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure comes back as a correction. Run no full suite and no `test:e2e`.

This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` sees no growth; if you touch one, pay for the growth in the same change. `scripts/check-state-declarations.sh` may require a `plot-state:` comment on a new persisted field; this slice adds none. Add no `spawn`/`execFile` outside `adapters/`. New functions are arrows; the closed sprint file's new group must stay readable by the sprint parser (it reads past it).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the shape route step and its reading in `packages/fleet/src/shared/auto-admit.ts` (and `auto-writes.ts` if the wiring needs a line), the route-line reader and the shape-route rows in `packages/domain` (`route-outcome.ts` neighbours, `sprint-findings.ts`), their tests, the charters' citations, the settings doc line and the changeset.

It does not own: `approvalArm`, `personCause`, `fleetdWroteOf` (#4078; read them, do not change them), the shape-round pass and record (#4087), `admitByCycle`'s decision (test only), and the plan file. No other slice of this plan is in flight. Write no sprint file by hand: the close writes the group.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
