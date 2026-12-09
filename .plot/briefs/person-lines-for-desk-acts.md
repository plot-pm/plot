## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Person lines for desk acts and holds)

- **Plan (canonical):** `docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/person-lines-for-desk-acts` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head
- **Sprint:** `the-fleet-stops-only-where-it-must`

This slice waits on `feature/route-run-log-steps` (merged as #4053), which put the `person` step in `RunLogStepSchema` and `personOutcome` / `encodePersonOutcome` in `packages/domain/src/rules/person-outcome.ts`. Its sibling `feature/person-run-log-lines` merged as #4056 and wrote the other five acts (`approve`, `merge`, and the three lifts) through `appendPersonLine`. `feature/sprint-close-writes-findings` waits on both slices and reads the lines they write.

### What to build

The sprint close must report the person touches of a sprint, and it reads `person` lines to do so. Six acts reach the fleet through a controller and leave no line: `continue`, `restart`, `amend`, `pr-hold`, `edit-hold` and `release-hold`. Append one `person` line when each act **lands**, through the board route and the board-free command of each:

| Act | Outcome text | Board route | Board-free command |
|---|---|---|---|
| `continue` | `continue: <branch>` | `packages/board/src/server/continue.ts` | `packages/fleet/src/server/entry/continue-command.ts` (`plot-continue-command.mjs`) |
| `restart` | `restart: <branch>` | `packages/board/src/server/restart.ts` | `packages/fleet/src/server/entry/restart-command.ts` (`plot-restart-command.mjs`) |
| `amend` | `amend: <branch>` | `packages/board/src/server/amend.ts` | `packages/fleet/src/server/entry/amend-command.ts` (`plot-amend-command.mjs`) |
| `pr-hold` | `pr-hold: #<pr>` | `packages/board/src/server/pr-hold-route.ts` (the hold handler) | `plot-ask.mjs pr-hold` in `packages/board/src/server/entry/main.ts` |
| `edit-hold` | `edit-hold: <branch>` | `packages/board/src/server/edit-hold-route.ts` (the hold handler) | `plot-ask.mjs edit-hold` |
| `release-hold` | `release-hold: <sha>` | `packages/board/src/server/release-hold-route.ts` (the hold handler) | `plot-ask.mjs release-hold` |

The three hold acts copy what #4056 did for their lifts: `appendPersonLine` (`packages/board/src/server/entry/person-line.ts`), called after the controller answers a landed result, with `appendLiftLine` in `main.ts` as the board-free shape (a failed append goes to stderr and never changes the exit code). Read the lift branches of the same three route files and of `main.ts` first, and add the hold branch beside each.

The three desk acts are different: `continueBranch`, `restartBranch` and `amendSlice` live in `packages/fleet/src/shared/` and are shared by the board route and the board-free command. Write the line once per act, not once per entry, or a landed act writes two lines on one path. Decide where the single call sits (inside the shared function, or in each caller) from how the two callers return their result, and say in the PR which you chose and why. A landed continue, restart or amend is the result with `kind: 'started'` (read `DeskContinuation` in `packages/fleet/src/shared/continue-command.ts`); `refused` and `failed` are not landed.

Build every outcome text with `encodePersonOutcome`, never by string concatenation. It refuses an empty detail and a detail with a line break.

The line's other fields are `plan`, `branch`, `pr`, `head` and `at`. Fill what the act knows (`branch` for the desk acts and `edit-hold`, `pr` for `pr-hold`, `head` for `release-hold`) and leave the rest `''`.

### Settled decisions — do not re-derive

**A refused act writes no line.** The `person` line records an act that happened. A refusal (`unattended`, `loop-alive`, `blocked-marker`, `already-held` and the rest) changed nothing, so a line would make the close count a touch that did not occur. Write after the controller returns its landed result, never before it asks.

**An unattended caller writes none.** Every one of these controllers refuses `PLOT_UNATTENDED=1`, so no agent reaches the writer. Do not add an `unattended` person line.

**The append never decides the act.** `appendPersonLine` catches every rejection and answers `false`. A run log that cannot be written must not fail a restart that already started a worker. Await the append, report a failure on stderr or in a `warning` where the result already has one, and return the controller's own result unchanged.

**A started `amend` writes one line, even when its record stamp warns.** `amendSlice` can answer `started` with a `warning` (the run started and the amendment record could not take the pid). The act landed, so the line is written.

**The `person` step is not `moved`.** It does not reset a slice's idle clock (`rules/slice-idle.ts:96`). `feature/route-run-log-steps` pinned that with a test; do not add `person` to anything that reads `moved`.

**Out of scope, deliberately.** `release-approve`, `release-finish`, `repair-pr`, a manual `dispatch`, `needs-design`, `supersede` and `story-status` write no line in this plan, and the lifts and `approve` / `merge` were #4056's. Do not touch them. The close names its list "acts a controller sees", so the scope is not a gap.

**Where the writer lives.** The domain workflows take ports and spawn nothing, and the layering rule forbids a controller or workflow from reaching a file. Put the append in the board entry layer or the fleet entry layer that already holds the run log, or add a `runLog` port to the workflow's ports. Do not import the run-log file adapter into a rule. `packages/fleet` may not import from `packages/board`: if the fleet side needs the writer, add it under `packages/fleet/src/shared/` or reach the `RunLog` port through `@plot-pm/domain`, and do not copy `appendPersonLine` without saying so in the PR.

**Absent is not false.** A hold has no plan, so `plan: ''` is not a reason to skip the line.

### Done when

The plan's `## Done when` list is the specification for the whole plan; this slice's `<!-- tests: -->` block names the assertions. Each one fails before the change:

- `packages/fleet/test/unit/continue-command.test.ts` — a landed continue appends one `person` line `continue: <branch>` (fails before: no line); an unattended refusal appends none.
- `packages/fleet/test/unit/restart-command.test.ts` — a landed restart appends `restart: <branch>`; a `loop-alive` refusal appends none.
- `packages/fleet/test/unit/amend-command.test.ts` — a started amendment appends `amend: <branch>`; a `blocked-marker` refusal appends none.
- `packages/board/test/unit/pr-hold-control.test.ts` — a landed hold appends `pr-hold: #<pr>`; an `already-held` refusal appends none.
- `packages/board/test/unit/edit-hold-route.test.ts` — a landed hold appends `edit-hold: <branch>`.
- **The plan names `packages/board/test/unit/release-hold-control.test.ts`, which does not exist on `main`.** Put the `release-hold: <sha>` assertion in `release-hold-route.test.ts` or `ask-release-hold.test.ts`, whichever already drives the hold, and say so in the PR (#4056 made the same move for the lift).

The assertions the plan does not list and a naive implementation fails without:

- **Exactly one line per landed act on each path.** Assert the run log holds one `person` line after a landed continue, restart or amend through the shared function, so a writer in both the shared function and its caller fails here.
- **Read each line back through the run-log decoder and call `personOutcome` on it**, so a writer that emits text the reader refuses fails here and not in the sprint close.
- **A run log that cannot be written leaves the act's result unchanged** for at least one desk act: the result stays `started` and the pid is the same.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add a changeset (`'plot'`, `patch` or `minor`, description first, `bumps:` block last). Do not commit a rebuilt board bundle: `scripts/check-no-bundle-diff.sh` refuses it. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, and if it does, remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

New functions are arrows (`export const f = (…) => …`), including helpers in tests.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

The plan's `## Docs to update` names `skills/plot/scripts/README.md` (the `plot-ask.mjs` row, and the rows of the continue, restart and amend commands). Say that these six acts write a `person` line, beside the five #4056 named. Leave the `route-decide` text to its own slice.

### Scope guard

This branch owns the six writers above, their tests, and the changeset. Other branches of the plan:

- `feature/person-run-log-lines` (merged, #4056) wrote `approve`, `merge` and the three lifts. This slice and that one both touch `pr-hold-route.ts`, `edit-hold-route.ts`, `release-hold-route.ts` and `main.ts`: that one the lift paths, this one the hold paths. Keep the diff to the hold branches and leave the lift code as merged.
- `feature/reviewer-routes-findings`, `feature/ticket-route-per-head`, `feature/high-arm-reads-routes`, `feature/route-decide`, `feature/fleetd-acts-on-routes` and `feature/fixer-reroutes` touch the review, ticket, arm and fixer code. None of them touches the files above, except that `feature/route-decide` adds its own `person` line and must not be written here.
- `feature/sprint-close-writes-findings` reads the lines this slice writes and waits on it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
