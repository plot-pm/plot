## Implementation brief — handoffs (slice: Run log times and hands)

- **Plan (canonical):** docs/plans/2026-12-05-handoffs.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4021 merged
- **Branch:** `feature/handoffs-run-log-times` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — one PR, reviewed as code

This slice is second in heading order. `feature/handoffs-run-log-reads-back` merged as #4025, so nothing waits. `feature/handoffs-nobody` and `feature/handoffs-nobody-placed` come after this slice and read the lines it writes.

### What to build

Two run-log gaps remain after #4025. Counted on this repository's live `run-log.tsv` on 2026-12-07 (6,972 lines): 656 of 659 `notified` lines read `1970-01-01T00:00:00.000Z` as their time, and a merge a person runs with `plot-ask.mjs merge` leaves no line, so it shows only as the host's `mergedAt`.

Build two changes:

1. **A `notified` line holds its send time in the outcome.** `notifyIdleSlices` (`packages/fleet/src/server/entry/registryd-main.ts`, near `:2336`) writes `outcome: status` and `at: item.episodeStart`. Write the outcome as `<status>: <ISO send time>`, the `<status>: <payload>` format `encodeNotifyOutcome` and `lastNotifiedChangesets` use (`packages/domain/src/rules/release-prepare.ts:156`, `:171`). Add a small pure domain rule that encodes and decodes it, named `notifiedSentAt` (the plan's `builds:` marker names this). It returns the send time, or `null` for a line that holds none (every line written before this slice, and `unaskable` or `failed` lines whose status carries no time are still read the old way). `at` stays the episode start.
2. **`plot-ask.mjs merge` appends one `merge` line after a merge that landed.** The call site is the `argv[0] === 'merge'` branch of `packages/board/src/server/entry/main.ts` (`:365`), after `mergeAt` returns `merged: true`. The line holds the PR, the pinned head (`sha`), the head branch, the plan that names the branch or `''`, outcome `merged by hand`, and `at` the merge time. It names no person. A refused merge (`merged: false`) appends nothing.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The send time goes into `outcome`, never an eighth column and never `at`.** `at` of a `notified` line is the idle episode's start and is the episode key (`idleEpisodeKey`, `packages/domain/src/rules/slice-idle.ts:81`; `recordedEpisodes`, `registryd-main.ts:1539`). Changing `at` would make every recorded episode miss its key, and the idle rule would notify again on every tick. An eighth column makes a released decoder skip the whole line (`run-log-file.ts` requires seven fields), with the same result. Nothing reads the outcome of a `notified` line today, so the outcome is the free place.

**A line already in the file stays valid.** An old `notified` line with the outcome `sent` has no time and reads `null`. Do not rewrite the file and do not add a migration.

**`notified` keeps its `plan` fallback to the branch** (`planOf(...) || branch`). A released reader skips a `notified` line with an empty plan and would notify again on every tick. This slice does not touch the fallback.

**The by-hand line is `step: 'merge'`, outcome `merged by hand`.** `merge` is an existing `RunLogStepSchema` value; add no new step in this slice (`nobody` is the third slice). The merge pass's own failed attempts also write `merge` lines (`auto-merge.ts`); the outcome text is what tells them apart. The line names no person because the PR index has no merged-by and Plot's records do not name one.

**The writer reads back through the file adapter.** The fleet and board tests pass in-memory fixtures that run no decoder, which is how 69 % of lines went unreadable unseen. Assert each new line by reading `runLogFile(...).read()`, so a line the decoder drops fails the test. #4025 made an empty `plan` decodable; the by-hand line may carry `plan: ''` and must still read back.

**One-shot process, no board.** `plot-ask.mjs` is a one-shot process with `leaveBoardRunsToTheBoard(true)` set. The append must be awaited before the process returns, and a failed append must not change the merge's exit code or output: the merge already happened. Report the append failure on stderr and return the merge's own code.

**Rules carried over from the repo.** Absent is not false: a missing or unreadable run log never turns a landed merge into a refusal. Read the exit code, not the emptiness. New functions you write are arrows. A TSDoc block states behaviour, not the history of the decision. `plot-ask.mjs` is reached by a shell, so the layering rule holds: the board entry calls the domain and the adapter, and spawns nothing new.

### Done when

The slice's `Failing first` list is the specification. Write each test red first:

- `packages/fleet/test/unit/registryd-idle.test.ts`: through the file adapter, a sent notification's line reads `sent: <ISO>` in its outcome and its `at` stays the episode start. A second tick on the same episode notifies nothing, which catches a change that moved the send time into `at`. A `notifiedSentAt` decode of an old `sent` line answers `null`.
- `packages/board/test/unit/ask-merge-run-log.test.ts` (new): a landed `plot-ask.mjs merge` appends one `merge` line with the outcome `merged by hand`, the PR, the pinned head and the head branch, and it reads back through `runLogFile`. A refused merge appends none. A failing append leaves the merge's exit code at 0. Put the encode and decode rule in `packages/domain` with its own unit test under `packages/domain/test/`.

Plus: a changeset for `plot` (a patch; description first, `bumps:` block last, then run `./scripts/check-changeset-packages.sh`). No generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches TypeScript only. If a `.sh` file changes, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- the `notifyIdleSlices` write in `packages/fleet/src/server/entry/registryd-main.ts` and `packages/fleet/test/unit/registryd-idle.test.ts`
- the `merge` branch of `packages/board/src/server/entry/main.ts` and `packages/board/test/unit/ask-merge-run-log.test.ts`
- one new rule under `packages/domain/src/rules/` with its test under `packages/domain/test/`

Verified at dispatch: no other `feature/handoffs-*` branch is in flight on origin. The two later slices (`nobody`, `nobody-placed`) touch `whoseTurn`, `auto-fixer.ts`, `delivery-placement.ts` and the board server's run-log read. Stay out of those files, and add no `nobody` step and no `RunLogStepSchema` value.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
