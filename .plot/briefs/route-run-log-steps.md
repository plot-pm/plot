## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Route and person steps)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/route-run-log-steps` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — one PR, reviewed as code

This slice is first in heading order and waits on nothing. Every other slice of the plan waits on it, directly or through another slice: `feature/person-run-log-lines` and `feature/person-lines-for-desk-acts` need the `person` step, `feature/route-decide` needs both new steps, and `feature/fleetd-acts-on-routes` writes the `route` lines.

### What to build

The run log has no way to record which route a finding took or which act a person performed. `RunLogStepSchema` (`packages/domain/src/ports/run-log.ts`) holds 16 steps, none for either. This slice adds the two steps and the domain rules that encode and decode their `outcome` text. It writes no line itself: the writers land in later slices.

Build three changes:

1. **`RunLogStepSchema` gains `route` and `person`.** Add both to the enum and to the TSDoc list of steps above it. The adapter (`packages/domain/src/adapters/run-log/run-log-file.ts`, `decodeRunLogLine`) already skips a line whose step the enum does not know, so the decoder needs no other change and the line format stays seven tab-separated fields.
2. **`routeOutcome` encodes and decodes a `route` line's outcome**, `<route> <severity>[ <key>][ by fixer]: <reason>`. `<route>` is one of `fixer`, `same-sprint`, `next-sprint`, `drop`, `unrouted`. `<severity>` is `HIGH`, `MEDIUM` or `LOW`. `<key>` is `F<n>` and is optional. `by fixer` marks a line written from a fixer reroute, and a line with no source is the reviewer's. The reviewer's word `ticket` is written `same-sprint`. It refuses a HIGH `drop`, an unknown route, and an `unrouted` line that carries a key.
3. **`personOutcome` encodes and decodes a `person` line's outcome**, `<act>: <detail>`.

Put both rules in the domain, in `packages/domain/src/rules/`, as arrow functions with a zod schema for the decoded value. `rules/unblock-outcome.ts` is the nearest model: a discriminated union with a `refused` arm, a `// plot-state:` classification comment, and a TSDoc block that states what the export does and how it fails. Export both from `packages/domain/src/index.ts`. Name the readers in the `RunLog` port's TSDoc: fleetd's per-key check before it writes, and the sprint close. No lifecycle decision reads a `route` or a `person` line.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**Neither new outcome is `moved`, so neither resets a slice's idle clock.** `episodeStartMs` (`packages/domain/src/rules/slice-idle.ts`) counts a line only where `line.outcome === 'moved'`. A route outcome starts with a route word and a person outcome starts with an act word, so neither equals `moved` and the clock does not move. Do not add a `moved` prefix to either to make a later reader easier. The test in `slice-idle.test.ts` holds this: a `route` line on the slice's branch leaves its episode start where it was.

**The key is optional on purpose.** Two kinds of line carry none: the key-free `unrouted <severity>: no-routes-line` and `routes-refused` lines that fleetd writes for a verdict with no usable `Routes:` line, and the plan-level `route` line that a later plan (`a-ticket-plan-routes-to-a-person`) writes. A decoder that required a key would drop both. Where a key appears on an `unrouted` line, `routeOutcome` refuses it, because an unrouted head has no keys.

**A HIGH `drop` is refused at the outcome, not only in the verdict reader.** The reviewer's own refusal (`reviewRoutes`, slice `feature/reviewer-routes-findings`) does not exist yet, and the outcome rule must hold on its own. A MEDIUM or LOW `drop` with a reason is valid.

**The reviewer's `ticket` is written `same-sprint` in the outcome.** The close and the ticket record both speak `same-sprint` and `next-sprint`; `ticket` is the reviewer's vocabulary inside a verdict file. Do not add `ticket` to the outcome's route enum.

**The reason is free text and may hold `:` and spaces.** Split on the first `: `, as `unblockOutcome` splits on its first line, so a reason such as `shape-disagreement — a person approves the plan` decodes whole. A decoder that splits on every colon drops the tail.

**No line reads these steps for a decision.** The domain here takes readings as values and no rule imports a port. Do not add a reader to `highArm`, `whoseTurn` or any arm: `highArm` reads the verdict file and the attempts record, never a `route` line.

**Rules carried over from related work.** Absent is not false: a `route` line with no key is a valid line, not a missing one. Read the exit code, not the emptiness. A released decoder skips a step it does not know, so rolling this slice out strands no reader.

### Done when

The plan's `## Slices` entry for this branch lists the tests; they are the specification. Write each so it fails before the change:

- `packages/domain/test/run-log-file.test.ts`: a line with step `route` and outcome `fixer HIGH F1: stays inside builds` decodes (before: the step is not in the enum and the line is skipped); a line with step `person` decodes.
- `packages/domain/test/route-outcome.test.ts` (new):
  - `next-sprint MEDIUM F3: two behaviours conflict` decodes to route `next-sprint`, severity `MEDIUM`, key `F3` and the reason.
  - `same-sprint HIGH F2 by fixer: changes the merge arm` decodes with source `fixer`.
  - `unrouted LOW: no-routes-line` decodes with no key.
  - `next-sprint HIGH: shape-disagreement — a person approves the plan` decodes with no key.
  - `drop MEDIUM F4: cosmetic` decodes.
  - `drop HIGH F1: x` refuses.
  - `unrouted HIGH F1: x` refuses.
  - An unknown route refuses.
- `packages/domain/test/slice-idle.test.ts`: a `route` line on the slice's branch does not move its clock.

Add an encoder round trip for each outcome shape: `routeOutcome` and `personOutcome` must decode what they encode. Without it, a writer in a later slice can pass its own test and still write a line this slice's decoder refuses.

Plus the repo's gates:

- Add a changeset for the `plot` package. Write the description first and the `bumps:` block last, then a `plan:` line inside it naming the plan file. Run `./scripts/check-changeset-packages.sh`.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` after you commit and before each push, and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e`.
- `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file and has no reason to. If one grows, pay for it in the same change by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, stores no number and has no override.
- The generated bundles carry no diff in a PR (`scripts/check-no-bundle-diff.sh`). Run `pnpm build:board` only to test, then restore the generated paths.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` on this branch's line in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/ports/run-log.ts`
- `packages/domain/src/rules/route-outcome.ts` and `packages/domain/src/rules/person-outcome.ts` (new)
- `packages/domain/src/index.ts` (the two exports)
- `packages/domain/test/run-log-file.test.ts`, `route-outcome.test.ts`, `slice-idle.test.ts` and a test for `personOutcome`
- one changeset file under `.changeset/`

Do not touch:

- `packages/domain/src/rules/slice-idle.ts`. The clock rule is already correct; only its test changes.
- any writer: `auto-fixer.ts`, `auto-ticket.ts`, the `plot-ask.mjs` entries, `continue-command.ts`, `restart-command.ts` and `amend-command.ts`. Those belong to `feature/person-run-log-lines`, `feature/person-lines-for-desk-acts` and `feature/fleetd-acts-on-routes`.
- `packages/domain/src/rules/review-verdict.ts`. It belongs to `feature/reviewer-routes-findings`.

No other branch of this plan is in flight: every other slice waits on this one. The sibling plans approved the same day (`a-plan-names-its-shape-and-what-it-keeps`, `the-shape-gates-hold-approval`) touch plan and gate files and not the run-log port.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
