## Implementation brief — handoffs (slice: Nobody on the board)

- **Plan (canonical):** docs/plans/2026-12-05-handoffs.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4021 merged
- **Branch:** `feature/handoffs-nobody-placed` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — one PR, reviewed as code

This slice is last in heading order. `feature/handoffs-run-log-reads-back` (#4025), `feature/handoffs-run-log-times` (#4032) and `feature/handoffs-nobody` (#4037) have merged, so nothing waits. Nothing waits on this slice; the plan's `## Later` views start after it.

### What to build

A slice PR that no actor will move has a run-log line since #4037 and no place on the board. Measured in an adopting repository, 21 to 26 November 2026: a PR conflicted with the default branch, the fixer's start was refused twice, and nothing acted on the PR for 24 minutes with no state that said so. On main today a conflicting PR with no live agent places under You › Blocks delivery as `merge-conflict` (`delivery-placement.ts:380`), but its DO cell reads `fixer not read`, because `rowConflictAction` (`packages/board/src/app/lib/agent-rows/delivery-row-facts.ts:43`) passes `fixer: 'unread'` for every row without `fixerInFlight`.

Build five things. The board computes no fixer step of its own.

1. **`nobodyHolds` in `packages/domain/src/rules/`** (next to `whose-turn.ts`). It takes a row's `headSha`, whether the PR is OPEN, the branch and the run-log lines (`RunLogLine[]`) and answers the newest `nobody` line for that branch whose `head` equals the row's `headSha`, or nothing. It holds while the PR is OPEN and no later `moved` line names the branch. Parse the cause from the outcome the way `nobodyEpisodesOf` does (text after the first `: `; `whose-turn.ts:80-90`) — reuse that parse, do not write a second one. A line with no `: `, an empty `head`, an empty row `headSha` and a `nobody` line on another branch each hold nothing.
2. **The board server's read of the run log.** Read it through `runLogFile({ cwd: repoRoot }).read()` and never by splitting `run-log.tsv`. Re-read only where the file's size or modification time changed: `statCache` plus `fileStatKey` (`packages/board/src/server/stat-cache.ts`), wired the way `spendCache` and `spendFor` are (`packages/board/src/server/agent-readings.ts:69-110`, a process-wide `Map` keyed by `repoRoot`). `/api/fleet` polls every 4 s per viewer; one stat per request is the budget, and a re-parse per request is the defect. A failed read returns `ok: false` so the cache holds nothing and the next call asks again.
3. **An optional `nobody: { cause, head, at }` field on `/api/fleet` rows** (`AgentRow`, `packages/board/src/contract/schema.ts`, `.optional()`, next to `fixerInFlight` at `:3455`; set by a function shaped like `withFixerInFlight`, `packages/board/src/server/fleet.ts:6968`). Absent means *not read or not nobody*; a client that does not know the field ignores it.
4. **The You reason `no-actor`** in `packages/domain/src/rules/delivery-placement.ts`: add it to `YouReason` (`:155`), `YOU_GROUP_OF` (`blocks-delivery`, `:232`), and `youCaseOfItem` after the `merge-conflict` line (`:380`) so a conflicting PR keeps its row. `WorkItemReading` gains the reading the rule needs (as `personComment?: boolean` at `:63` does). Add the reason where the other reasons are enumerated: `delivery-row-form.ts:267` (the form's case word) and `:314` (the verb table), and `todo-list.ts:32`. `grep -rn "'pr-held'" packages` lists every site; a reason missing from one is a type error or a silent omission, so check each.
5. **The verbs, and the fixer hold passed to `conflictActionOf`.** In `delivery-row-form.ts` the table at `:314` gives each reason a `verb`, an `action`, a `tone` and a `consequence`. `ci-red-attempts-spent` reads **Fix CI**; a refused fixer start reads **Repair the fixer** with the refusal (`role-files-failed`, `role-command-refused`, …) as its consequence. The wording is for this slice to settle; each verb and consequence is a domain property with a unit test, and one browser test shows the row renders it. A `conflict-attempts-spent` row stays `merge-conflict`, and `rowConflictAction` passes `{ step: 'hold', reason: 'conflict-attempts-spent' }` in place of `'unread'` when the row's `nobody.cause` is that word, so the DO cell reads `fixer budget spent` (`conflict-action.ts:36-38`).

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The board reads the line fleetd wrote and decides nothing else.** The snapshot holds readings and no verdict (`packages/domain/src/entities/snapshot.ts:219-221`), so fleetd's step is not on it, and a board-side `slicePrNext` or `fixerPrNext` call would be a second decision free to drift from fleetd's. Do not add one. `whoseTurn` (`whose-turn.ts`) is fleetd's rule; this slice does not call it.

**No turn chip.** The Delivery tab already states the turn: a You row is the person's turn, the By cell names the acting agent (`workByCell`, `delivery-row-form.ts:465`), and `conflict`, `blocked` and `stuck` name their cases. A chip repeats them and adds a cell with no fact. `nobody` shows as a placed row only.

**A held `nobody` line is keyed to the head.** A line on an older head holds nothing, and a later `moved` line naming the branch ends it (a fixer, review or worker step moved the slice). That is why the rule takes the run-log lines and not only the newest `nobody` one.

**The index and the log never say "no".** A missing or unreadable `run-log.tsv`, a decoder that drops a line, and a missing row field each read *no `nobody` reading*: the row places as it does today and shows nothing false (Manifesto 3). Never place `no-actor` from absence.

**`ci-red-attempts-spent` places no row today.** `fleet-stuck` fires only where the *correction* budget is spent (`delivery-placement.ts:377`), so a spent CI-red fixer budget with corrections left is the case this slice gives a row for. Do not widen `fleet-stuck`.

**Left open by the plan; this slice answers neither and records the choice in the PR body.** `[question-fleetd-stopped]`: with fleetd stopped, no line is written and an existing line keeps holding until the head moves. Place from the line alone; `conflictActionOf` already answers `fleet stopped` (`conflict-action.ts:62`) and the Fleet header carries the stopped case. `[question-conflict-attempted]`: `conflict-attempted` is never `nobody` here, because another merge moves the base tip. Both stay open in the plan; do not mark them settled.

**Rules carried over unchanged.** Absent is not false. Read the exit code, not the emptiness. New functions you write are arrows (`export const f = (…) => …`); a board file is not migrated, but the function you write is an arrow. A TSDoc block states behaviour and failure, not the history of the decision. Every rendered state is a domain property: the placement, the verb and the consequence are asserted in domain unit tests, and the browser test shows only that the row renders them. Content stays in its box: no text, chip or control crosses its card's edge at any width, asserted at 375 px.

### Done when

The slice's `Failing first` list is the specification. Write each test red first:

- `packages/domain/test/delivery-placement.test.ts`: an item with a `ci-red-attempts-spent` `nobody` reading places under You › Blocks delivery as `no-actor`; one with a `conflict-attempts-spent` reading and `mergeConflict` stays `merge-conflict` (this catches `no-actor` placed before `merge-conflict`); an item with no `nobody` reading places as before.
- `packages/domain/test/nobody-holds.test.ts` (new): a line on an older head holds nothing; a `moved` line on the branch after the `nobody` line holds nothing; a `moved` line on another branch does not end it; a closed PR holds nothing; the newest of two `nobody` lines on the same head wins.
- A test of the server read that counts reads: two `/api/fleet` builds with an unchanged `run-log.tsv` parse it once, and a changed size or mtime parses it again. Read the log through the file adapter, not an in-memory fixture, so a line the decoder drops fails the test.
- `packages/domain/test/conflict-action.test.ts` or the board's row-facts test: `rowConflictAction` of a row whose `nobody.cause` is `conflict-attempts-spent` reads `fixer budget spent`.
- One browser test that a `no-actor` row renders its verb and consequence under Blocks delivery, with no cell overflowing its box at 375 px.

Plus: a changeset for `plot` and one for `@plot-pm/board` where the package changes (patch; description first, `bumps:` block last, then run `./scripts/check-changeset-packages.sh`). No generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches TypeScript only. If a `.sh` file changes, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- the new `nobodyHolds` rule and `packages/domain/test/nobody-holds.test.ts`
- `packages/domain/src/rules/delivery-placement.ts`, `delivery-row-form.ts`, `todo-list.ts` for the `no-actor` reason, and their tests
- the board server's run-log read (`packages/board/src/server/`), the `nobody` field in `packages/board/src/contract/schema.ts`, and `delivery-row-facts.ts`

Stay out of `packages/fleet`, `whose-turn.ts` and the run-log writers: slices 1 to 3 own them and have merged. `plot-ask.mjs merge` and the notified-line send time (#4032) are context, not scope. No other `feature/handoffs-*` branch is in flight at dispatch (`git ls-remote --heads origin 'feature/handoffs-*'` showed none on origin/main at `0fa5a39de`); verify again before you start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
