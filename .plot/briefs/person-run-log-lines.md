## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Person lines)

- **Plan (canonical):** `docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/person-run-log-lines` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's `plot/review` status on the PR head
- **Sprint:** `the-fleet-stops-only-where-it-must`

This slice waits on `feature/route-run-log-steps`, which merged as #4053 on 2026-12-08 and put the `person` step in `RunLogStepSchema` and `personOutcome` / `encodePersonOutcome` in `packages/domain/src/rules/person-outcome.ts`. `feature/person-lines-for-desk-acts` waits on the same slice and writes the other six acts; `feature/sprint-close-writes-findings` waits on both and reads the lines this slice writes.

### What to build

A person's `approve`, `plot-ask.mjs merge` and three lifts reach the fleet through a controller and leave no line a later reader can count. Only the merge writes a run-log line today (`appendHandMergeLine`, `packages/board/src/server/entry/main.ts:340`, outcome `merged by hand`). The sprint close must report the person touches of a sprint, and it reads `person` lines to do so.

Append one `person` line when the act **lands**, for these five acts, through both the board route and the board-free command of each:

| Act | Outcome text | Where it lands |
|---|---|---|
| `approve` | `approve: <plan slug>` | `plot-approve-command.mjs` and `POST /api/approve` (`packages/board/src/server/approve.ts`, `entry/approve.ts`, `entry/approve-command.ts`) |
| `merge` | `merge: #<pr>` | `plot-ask.mjs merge`, beside the existing `merged by hand` line |
| `pr-hold-lift` | `pr-hold-lift: #<pr>` | `prHoldLiftAt` over `entry/pr-hold.ts`, `pr-hold-route.ts`, `plot-ask.mjs pr-hold-lift` |
| `edit-hold-lift` | `edit-hold-lift: <branch>` | `entry/edit-hold.ts`, `edit-hold-route.ts`, `plot-ask.mjs edit-hold-lift` |
| `release-hold-lift` | `release-hold-lift: <sha>` | `entry/release-hold.ts`, `release-hold-route.ts`, `plot-ask.mjs release-hold-lift` |

Build every outcome text with `encodePersonOutcome`, never by string concatenation. It refuses an empty detail and a detail with a line break, and a writer that skips it can emit a line `personOutcome` refuses on read.

The line's other fields are `plan`, `branch`, `pr`, `head` and `at`. Fill what the act knows and leave the rest `''`, as `appendHandMergeLine` does for a rejection. The merge line's `plan` comes from `planOf(branch)`; reuse it.

### Settled decisions — do not re-derive

**The merge keeps its `merged by hand` line, and the `person` line goes beside it.** `[decision-person-writers]` settles this for the plan; `[question-person-on-merge]` (replace the old outcome instead) stays open and belongs to a later plan. Removing or rewording `merged by hand` breaks `ask-merge-run-log.test.ts`, which pins it at lines 66, 94 and 101, and breaks any reader of that line. A landed merge therefore yields **two** lines.

**A refused act writes no line.** The `person` line records an act that happened. A refusal (`not-held`, `head-moved`, `unattended` and the rest) changed nothing, so a line for it would make the close count a touch that did not occur. Write after the controller returns its landed result, never before it asks.

**An unattended caller writes none either.** Every one of these controllers refuses `PLOT_UNATTENDED=1`, so no agent reaches the writer; do not add an `unattended` person line.

**The append never decides the act.** `appendHandMergeLine` catches every rejection and answers `false`. A run log that cannot be written must not fail a merge that already landed, and it must not turn a landed lift into an error. Follow that shape: await the append, swallow its failure, return the controller's own result unchanged.

**The `person` step is not `moved`.** It does not reset a slice's idle clock (`rules/slice-idle.ts:96`). `feature/route-run-log-steps` pinned that with a test; do not add `person` to anything that reads `moved`.

**Hold writes are out of scope.** `pr-hold`, `edit-hold` and `release-hold`, and `continue`, `restart` and `amend`, belong to `feature/person-lines-for-desk-acts`. `release-approve`, `release-finish`, `repair-pr`, a manual `dispatch`, `needs-design`, `supersede` and `story-status` write no line in this plan. Do not touch them: the close names its list "acts a controller sees", and the scope is deliberate.

**Where the writer lives.** The domain workflows (`workflows/pr-hold.ts`, `edit-hold.ts`, `release-hold.ts`) take ports and spawn nothing, and the layering rule forbids a controller or workflow from reaching a file. Put the append in the board entry layer that already owns `RunLog` (as `appendHandMergeLine` does), or add a `runLog` port to the workflow's ports. Do not import the run-log file adapter into a rule.

**Absent is not false.** A plan that no file names (a lift has no plan) gives `plan: ''`; it is not a reason to skip the line.

### Done when

The plan's `## Done when` list is the specification for the whole plan; this slice's `<!-- tests: -->` block names the assertions. Each one fails before the change:

- `packages/board/test/unit/ask-merge-run-log.test.ts` — a landed merge appends a `person` line with outcome `merge: #<pr>` beside the `merge` line (fails before: one line); a refused merge appends none. Keep the existing assertions on `merged by hand`.
- `packages/board/test/unit/pr-hold-control.test.ts` — a landed lift appends one `pr-hold-lift: #<pr>` line; a refused lift appends none.
- `packages/board/test/unit/edit-hold-route.test.ts` — a landed `edit-hold-lift` appends `edit-hold-lift: <branch>`; a `not-held` refusal appends none.
- A landed `release-hold-lift` appends `release-hold-lift: <sha>`; a `head-not-held` refusal appends none. **The plan names `packages/board/test/unit/release-hold-control.test.ts`, which does not exist on `main`** (measured 2026-12-09 at `9c66d6c52`). Put these assertions in `release-hold-route.test.ts` or `ask-release-hold.test.ts`, whichever already drives the lift, and say so in the PR.
- `packages/board/test/unit/approve.test.ts` — a landed approve appends one `person` line naming the plan; a refused approve appends none.

Each landed-act test should read the line back through the run-log decoder and call `personOutcome` on it, so a writer that emits text the reader refuses fails here and not in the sprint close.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add a changeset (`'plot'`, `patch` or `minor`, description first, `bumps:` block last). Do not commit a rebuilt board bundle: `scripts/check-no-bundle-diff.sh` refuses it. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, and if it does, remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

New functions are arrows (`export const f = (…) => …`), including helpers in tests.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

The plan's `## Docs to update` names `CLAUDE.md` (*The Master Agent Uses The Controllers*) and `skills/plot/scripts/README.md` (the `plot-ask.mjs` row). Update the README row to say the five acts write a `person` line; leave the `route-decide` text to its own slice.

### Scope guard

This branch owns the five entry writers above, their tests, and the changeset. Other branches of the plan in flight or waiting:

- `feature/person-lines-for-desk-acts` writes `continue`, `restart`, `amend` and the three hold acts, in `packages/fleet/src/shared/{continue,restart,amend}-command.ts` and the three hold entries. The two slices both touch `entry/pr-hold.ts`, `entry/edit-hold.ts` and `entry/release-hold.ts`: this one the lift paths, that one the hold paths. Keep the diff to the lift functions so the two rebase cleanly.
- `feature/reviewer-routes-findings`, `feature/ticket-route-per-head`, `feature/high-arm-reads-routes`, `feature/route-decide`, `feature/fleetd-acts-on-routes`, `feature/fixer-reroutes` and `feature/sprint-close-writes-findings` touch the review, ticket, arm and close code. None of them touches the files above.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
