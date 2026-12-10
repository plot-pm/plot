## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: fleetd admits)

- **Plan (canonical):** `docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/fleetd-runs-admission` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is the review

This slice waits on `feature/cycle-admits-sprint-tickets` (#4083, merged) and `feature/admission-line-receipt` (#4086, merged); both are on `origin/main`. `feature/cycle-plan-approval` waits on this slice.

### What to build

Today `plot-sprint-member.mjs admit <sprint> <slug> --pr <n>` exists and runs under `PLOT_UNATTENDED=1` behind the `Auto-admit` switch, and nothing calls it. An Approved plan that fleetd's ticket-planning pass caused stays outside the sprint until a person runs `admit`. This slice adds fleetd's **admission pass**: with `Auto-admit` on, for each Approved plan whose `Issue:` names a ticket in one of this machine's own ticket records, fleetd runs `admit` once, writes one `route` run-log line per admission, and logs each refusal once per plan and reason.

Build it on the sibling pass. `packages/fleet/src/shared/auto-ticket-plan.ts` (`runAutoTicketPlanPass`, wired in `auto-writes.ts` next to the `runAutoShapeRoundPass` call) is the shape to copy:

- a `World` interface that a test replaces (`TicketPlanWorld`): the ticket PR numbers, `tickets.read`, the plan listing, the switch (`readSwitch(opts, 'autoAdmit')` through `fleet-settings-store.ts`), the process call;
- a `once(key, line)` closure over a `logged` set that the daemon holds, for the "once per daemon life" part;
- `.catch(...)` + `warn(...)` at the call site, and the `if (!stopped())` guard, because `admit` pushes to the default branch.

Pieces to write:

1. **A domain rule that picks the candidates**, in `packages/domain/src/rules/` (name it for what it answers, for example `admissionCandidates`): from the Approved plans' `Issue:` fields and the ticket records, which plans name a ticket this machine holds a record for, and for which PR. Use `planOfIssue` (`rules/plan-reference.ts`) so `#12`, `12` and `PROJ-123` match as the ticket-plan pass matches them, and read the ticket record's `routes` the way `admitByCycle` does. The rule decides; the pass only reads and calls. Test it in `packages/domain/test/`.
2. **The pass**, `packages/fleet/src/shared/auto-admit.ts` (new), which for each candidate whose active sprint holds no line runs `admit` and handles the outcome.
3. **The call to `admit` goes through the `Scripts` port**, not a new `spawn`: `scriptsOf(opts).awaited('board/plot-sprint-member.mjs', ['admit', sprint, slug, '--pr', String(pr)], { env: { PLOT_UNATTENDED: '1' } })` (check `ScriptOptions` for the env and cwd fields; `auto-design.ts:765` sets `PLOT_UNATTENDED` the same way). `awaited` runs a `.mjs` under Node and reports the exit code; `admit` prints `<reason>\t<detail>` on stderr for a refusal and its summary on stdout for an admission (`sprint-member.ts` `runAdmit`). Parse that, never the emptiness of the output.
4. **The `route` line** on a landed admission, written through the run log the way `route-lines.ts:166` writes its lines (`step: 'route'`, `outcome` from `encodeRouteOutcome`). Read `route-lines.ts` and `packages/domain/src/rules/` for the `route` outcome encoding before you write a new one; if no encoding fits an admission, report that instead of inventing a format.
5. **The refusal log, once per plan and reason, across a restart.** The in-memory `logged` set covers one daemon life. The plan requires that a restart with the same run log logs no second line, so the pass reads the run log for an earlier line of the same plan and reason before it writes one, as `nobodyEpisodesOf` (`rules/whose-turn.ts`) is read in `auto-ticket-plan.ts`. Add the line's encoding to the domain, with a round-trip test.

### Decisions the plan settles — do not re-derive them

**fleetd does not run `admit` for a ticket it holds no record of.** `[decision-cycle-runs-where-the-ticket-was-opened]`: ticket records, start records and the run log are machine-local (`.plot/state/` under the common git dir). A second machine's fleetd has no record for PR 12, so it has no candidate, calls nothing and logs nothing. Do not read `issues.json` or the PR index to find candidates instead: CLAUDE.md states no lifecycle decision reads `issues.json`, and the index never says no. The naive build that lists Approved plans with an `Issue:` and calls `admit` for each passes every single-machine test and runs `admit` on every machine; the plan's last test (a state home with no ticket record gets no admit call and no log line) catches it.

**The pass never writes the sprint file.** It calls the controller and stops at its refusal. A refused `admit` is the end of that action: `already-member`, `removed-by-person`, `not-a-finding-ticket`, `not-same-sprint`, `item-not-in-sprint`, `sprint-ambiguous`, `done-when-missing`, `plan-not-approved`, `push-locked`, `push-refused` and `auto-admit-off` write nothing to the sprint. Do not retry inside the pass, do not edit a sprint file by hand, and do not add a second caller of `addSprintMember`. `push-locked` is retried by the next pass, which is the plan's `[decision-admit-pushes]`; the refusal log still holds one line per plan and reason, so a lock held for ten passes writes one line.

**`removed-by-person` is a person's act and stays one.** A plan on a struck or deferred line gets no `admit` call at all: the candidate rule reads the sprint's lines first, as `[decision-admission-any-line]` says, so the pass does not even log a refusal. The test is "a plan on a struck sprint line gets no admit call". `admit` still asks again at write time, so a race is covered twice.

**A plan already on a live line gets no call either.** The second pass after an admission calls nothing ("a second pass calls nothing"), without relying on `admit`'s `already-member` refusal. Decide it from the sprint file the pass read.

**With `Auto-admit` off the pass calls nothing**, and it does not even read the ticket records. `admit` under `PLOT_UNATTENDED=1` also refuses `auto-admit-off` itself; both layers stay. Turning the switch off signals no process (`[decision-auto-admit-off-in-flight]`).

**The sprint is read from `origin/<default>`**, as `admit` reads it, not from the working tree of the main checkout. The ticket-plan pass reads plans through `refs.listBlobs`/`readBlobs` for the same reason: a stale checkout must not decide. Pass the active sprint's slug to `admit`; if the pass finds no Active sprint or more than one (`activeSprintOf`, `rules/sprint-ticket-record.ts`), it calls nothing and logs once, because `sprint-ambiguous` is `admit`'s refusal to give and the pass need not repeat the rule.

**One `admit` per plan per pass, and the pass stays inside the scan budget.** `admit` fetches, takes the push lock and pushes; it is slow and shared. Run candidates in sequence, bound the number per pass the way `[decision-idea-cap]` bounds the Idea start (one per pass is the safe default; state your choice in the PR), and let the next pass take the rest.

Carried over unchanged from the related work: absent is not false — a ticket record that does not read (`'unreadable'` in `admitByCycle`'s readings) is `unaskable`, logged once, never read as "no ticket"; a failed read of the plan listing settles nothing that pass; read the exit code of `admit`, not whether its stdout is empty. A new function is an arrow function, and the domain keeps readings as values and imports no port.

### Done when

The plan's tests for this slice are the specification:

- `packages/fleet/test/unit/auto-admit.test.ts` (new): an Approved plan whose `Issue:` names PR 12's ticket, every head routed `same-sprint`, gets one `admit` call and one `route` line (fails before: no pass exists); with `Auto-admit` off nothing is called; a second pass calls nothing; a plan on a struck sprint line gets no `admit` call; a refused `admit` logs once, and not again on the next pass or after a restart with the same run log; a state home with no ticket record for PR 12, the second machine's reading, gets no `admit` call and no log line for the same plan.
- A domain test for the candidate rule, and one for the refusal line's encoding.

What each catches that a naive build passes without: the no-ticket-record test catches a pass that lists plans and never asks whose record it is; the restart test catches a `once` held only in memory; the struck-line test catches a pass that leans on `admit`'s own refusal and logs a refusal for a person's removal.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. Add a changeset for `@plot-pm/board` or `plot` as the changed files require, description first and the `bumps:` block last. Do not commit generated bundles under `skills/plot/scripts/board/` (`check-no-bundle-diff.sh`). The "One place reaches a process" CI ratchet counts `spawn`/`execFile` in `packages/**/*.ts` outside `adapters/`: this slice adds none, so it must not move that count. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` on this slice's line in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. The docs the plan lists (CLAUDE.md on the `admit` verb, the `plot-sprint-member.mjs` row in `skills/plot/scripts/README.md`, the fleet settings documentation) belong to the slices that built those pieces; add to CLAUDE.md only the sentence that says fleetd now calls `admit`, with the once-per-plan-and-reason refusal log.

### Scope guard

This branch owns: `packages/fleet/src/shared/auto-admit.ts` (new), its wiring in `packages/fleet/src/shared/auto-writes.ts`, its test under `packages/fleet/test/unit/`, the new candidate rule and refusal-line encoding under `packages/domain/src/rules/` with their tests, and the one CLAUDE.md sentence.

Other branches of this plan: `feature/cycle-admits-sprint-tickets` (merged) owns `admit`, `admitByCycle` and the push; extend nothing in them and change none of their refusals. `feature/admission-line-receipt` (merged) owns the receipt; the pass never touches a receipt. `feature/fleetd-plans-same-sprint-tickets` (merged) owns `auto-ticket-plan.ts`; read it, copy its shape, and leave it unchanged. `feature/cycle-plan-approval` waits on this slice and owns the approval pass; touch nothing of it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
