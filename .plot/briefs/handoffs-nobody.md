## Implementation brief — handoffs (slice: Nobody)

- **Plan (canonical):** docs/plans/2026-12-05-handoffs.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4021 merged
- **Branch:** `feature/handoffs-nobody` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — one PR, reviewed as code

This slice is third in heading order. `feature/handoffs-run-log-reads-back` (#4025) and `feature/handoffs-run-log-times` (#4032) have merged, so nothing waits. `feature/handoffs-nobody-placed` comes after this slice and reads the `nobody` line this slice writes.

### What to build

A slice PR that no actor will move has no name today. Measured in an adopting repository, 21 to 26 November 2026: one PR conflicted with the default branch, the fixer's start was refused twice, and nothing acted on the PR for 24 minutes with no state that said so. Four workers that ended with a question produced twelve failed notifications and the fleet stopped for 4 days 8 hours.

Build three things, all in fleetd and the domain. Build no board code.

1. **`whoseTurn`, a pure rule in `packages/domain/src/rules/`.** It takes one `FixerTickResult` (`packages/fleet/src/shared/auto-fixer.ts:139`: `pr`, `step`, optional `started`) as a value and answers `fleet`, `unread`, or `nobody` with a cause. The domain rule must not import the fleet type: declare the input shape it needs in the domain and let the fleet result satisfy it structurally.
   - `nobody` where the step is `hold` with reason `conflict-attempts-spent` (`slice-pr-next.ts:475`) or `ci-red-attempts-spent` (`slice-pr-next.ts:405`; the conflict arm's `none('ci-red-attempts-spent')` at `:439` is a different arm — read both before you decide which results reach `whoseTurn`).
   - `nobody` where the step is `fixer` and the start was refused before an agent ran: `fixer-start-failed` (the held-after-failed-start answer, `auto-fixer.ts:552`) and the refusals `role-files-failed`, `role-command-refused`, `findings-unread`, `findings-empty`, `worktree-leftover`, `worktree-failed`.
   - `fleet` for a refusal the next tick can clear: `lock-held`, `pr-not-open`, `head-moved`, `not-conflicting`, `unaskable`, and the admission refusals (`fixer-busy`, `queue-unread`, `no-free-agent`, `starved`).
   - `unread` for a hold whose reading was unread. Never `nobody`.
   - Every other step answers `fleet`. Where a `FixerStartRefusal` the plan does not name (`no-branch`, `no-head`, `append-failed`, `command-exited-unstarted`) needs a decision, answer `fleet`, say so in the TSDoc, and report the case in the PR body. Do not widen `nobody` by guess.
2. **The `nobody` run-log step.** Add `'nobody'` to `RunLogStepSchema` (`packages/domain/src/ports/run-log.ts:37`). A released decoder skips an unknown step (`run-log-file.ts`), so an older reader ignores the line. This slice is the one that adds the value, as the plan says.
3. **fleetd records and notifies once per episode.** On a `nobody` answer in the fixer pass, send one notification through the `Notifier` that `notifyIdleSlices` uses (`registryd-main.ts:2339`) and append one run-log line: step `nobody`, the PR's branch, its head SHA, the plan that names the branch (`planNameOf`, the lookup `fixerLine` already uses), `at` the send time, and the outcome `<status>: <cause>` built with `encodeNotifyOutcome` (`release-prepare.ts:156`). `fixerLine` (`auto-fixer.ts`) is the model for a line that names its plan. The episode key is `(branch, head, cause)`; the run-log lines already written are the recorded set, read back through the file adapter the way `recordedEpisodes` reads `notified` lines. A new head or a new cause opens a new episode. Thread the `Notifier` into the fixer pass through its existing world or options; the fixer pass has none today.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The turn comes from fleetd's own tick result, not from the placement and not from log lines.** The board does not decide `nobody` in the next slice either; it reads the line this slice writes. The snapshot holds readings and no verdict (`packages/domain/src/entities/snapshot.ts:219-221`), so the step does not go on it. Do not add a `slicePrNext` or `fixerPrNext` call anywhere outside the fixer pass.

**`start: 'failed'` and the run-log line are two records of one refusal, and `whoseTurn` needs neither.** A start the CLI refused sets `start: 'failed'` on its attempt (`entities/fixer-attempts.ts:57-71`) and `failedStartHolds` holds every later tick on that head. A refusal before the attempt is appended writes nothing to `fixer-attempts`; its only record is the `fixer-start` line `failed: <why>` (`auto-fixer.ts:362-380`). `whoseTurn` reads the tick's own start outcome, so it works for both. Do not read `fixer-attempts` from the rule.

**The outcome format is `<status>: <payload>`; the key is the line, not a new store.** `encodeNotifyOutcome` and `notifiedSentAt` (#4032, `packages/domain/src/rules/notified-sent-at.ts`) already use it. Nothing about an episode lives in memory only: a fleetd restart must not send the notification again. Assert that.

**One notification per episode means the second tick on the same head sends nothing.** A new head sends one. A new cause on the same head sends one. A failed or `unaskable` send still writes the line, as `notifyIdleSlices` does, so a missing `Notify command` does not turn into one attempt per tick (the 12 failed notifications measured above).

**Assert each new line by reading it back through `runLogFile(...).read()`**, not through `runLogFixture`. The in-memory fixture runs no decoder, which is how 69 % of fleetd's lines went unreadable unseen before #4025. A `nobody` line the decoder drops must fail the test.

**Rules carried over unchanged.** Absent is not false: an unread reading answers `unread`, never `nobody` and never `fleet` by default. Read the exit code, not the emptiness. New functions you write are arrows. A TSDoc block states behaviour and failure, not the history of the decision. A failed append must not stop the tick or the other PRs' results.

**Left open by the plan, and out of this slice.** `[question-fleetd-stopped]` (does the board place `no-actor` from the stopped header) and `[question-conflict-attempted]` (is `conflict-attempted` ever `nobody`) are unanswered and belong to the board slice. `conflict-attempted` answers `fleet` here. The merge pass's holds (`auto-merge.ts:270`) are not read. No ticket arm for the spent budgets.

### Done when

The slice's `Failing first` list is the specification. Write each test red first:

- `packages/domain/test/whose-turn.test.ts` (new): `conflict-attempts-spent`, `ci-red-attempts-spent`, `fixer-start-failed` and `role-command-refused` answer `nobody` with their cause; `lock-held` and an `unread` hold do not. Add a case per remaining refusal named above so a refusal added to `FixerStartRefusal` later has a visible default.
- `packages/fleet/test/unit/auto-fixer.test.ts`: a `ci-red-attempts-spent` hold appends one `nobody` line and sends one notification; a second tick on the same head sends none (this catches a recorded set that lives in memory or is keyed without the head); a new head sends one (this catches a key without the head); a send that fails still appends the line and the next tick sends nothing.

Plus: a changeset for `plot` (a patch; description first, `bumps:` block last, then run `./scripts/check-changeset-packages.sh`). No generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches TypeScript only. If a `.sh` file changes, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- the new `whoseTurn` rule under `packages/domain/src/rules/` and `packages/domain/test/whose-turn.test.ts`
- the `'nobody'` value in `packages/domain/src/ports/run-log.ts`
- the fixer pass in `packages/fleet/src/shared/auto-fixer.ts`, its `Notifier` wiring in `packages/fleet/src/server/entry/registryd-main.ts`, and `packages/fleet/test/unit/auto-fixer.test.ts`

The later slice `feature/handoffs-nobody-placed` owns `delivery-placement.ts`, `nobodyHolds`, the board server's run-log read and the `/api/fleet` field. Stay out of those files. Slices 1 and 2 are merged; their files (`notified-sent-at.ts`, the `notifyIdleSlices` write, `plot-ask.mjs merge`) are context, not scope. Verify no other `feature/handoffs-*` branch is in flight before you start (`git ls-remote --heads origin 'feature/handoffs-*'`).

If you find something the plan did not anticipate, report it rather than improvising outside scope.
