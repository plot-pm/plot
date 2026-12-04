## Implementation brief — a-runner-failure-costs-no-correction (slice: Rerun)

- **Plan (canonical):** `docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md` on `main`
- **Approved:** 2026-12-04, jwloka, plan-PR #3877 merged
- **Branch:** `bug/a-runner-failure-costs-no-correction` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is slice 3 of 3 and the only one that changes behaviour. It waits on `bug/a-failed-run-names-its-cause` (#3878, `runFailureCause` in `packages/domain/src/rules/run-failure-cause.ts`) and `bug/a-failed-run-reads-its-steps` (#3889, jobs and steps on `ShaRun`). Both are on `main` at `d99ed48b5`. Nothing waits on this slice.

### What to build

PR #3868 lost its last CI correction attempt on 2026-12-04 to failures the runner caused. The `gates` job was cancelled after 9 minutes (run 47238382825, attempt 1). The fixer tick then asked for a rerun and wrote `no-failed-run`, because no run had concluded `failure` and `plot-host.sh rerun-failed` skips a `cancelled` run. It started a fixer and spent a `ci` attempt. Attempt 2 failed in step "Install Playwright system packages", and a fixer was not needed: attempt 3 passed with no code change.

The change is in the fixer tick, `packages/fleet/src/shared/auto-fixer.ts`:

1. **Rerun accepts `cancelled`.** `rerunFailedJobs` (the `no-failed-run` test, `run.conclusion === 'failure'`) and the `rerun-failed|rerun-all)` arm of `skills/plot/scripts/plot-host.sh` treat a `cancelled` run as rerunnable, not only `failure`.
2. **Cause before fixer.** Where the selection answers `fixer` with `ci-red` evidence, the tick reads the head's runs (`world.build(opts).runsForSha`, which now returns jobs and steps for failed and cancelled runs) and calls `runFailureCause(runs, { runnerSteps, aggregateSteps })`. Read both lists from the `Runner steps` and `Aggregate steps` config keys, split on commas and trimmed, through the same async config read `registryd-main.ts` uses for `Checks wait`. This repository declares `Runner steps: Install Playwright system packages` and `Aggregate steps: Require the selected jobs`. No caller reads either key yet, so wiring them is part of this slice.
3. **`runner` reruns and spends nothing.** On `runner` the tick reruns the head's failed jobs, records the rerun with a new `cause: 'runner'` field, writes a run-log line (`fixerLine(..., 'ci-rerun', ...)`), and records no attempt in `attempts`. `FIXER_ATTEMPTS_BUDGET` stays 2 and `fixerAttemptsSpent` counts nothing for this path.
4. **Bound and hold.** After the bound below, a further `runner` answer holds the PR with the reason `ci-runner-failure`, writes a run-log line, and leaves the budget whole. A new hold reason goes through `SlicePrHold` in `rules/slice-pr-next.ts`, which `ci-red-attempts-spent` already uses; find every place that names it (`git grep ci-red-attempts-spent packages skills`, including `skills/plot/scripts/board/plot-fleetd.mjs`, which is generated and not committed) so the board's PR row shows the new reason.
5. **`change` and `unknown` start the fixer as today** and spend one attempt. The fixer prompt (`rules/fixer-start.ts`, the `ci-red` branch) names the cause it read.

### The decisions the plan settles — do not re-derive them

**`unknown` keeps today's behaviour.** A reading with no job facts (Jenkins, Bitbucket, the fixture, a failed jobs request) answers `unknown` and spends an attempt. A missing reading never frees a rerun loop. The alternative, treating `unknown` as `runner`, loops reruns against any connector that cannot read jobs.

**Runner step names come from config, not code.** Plot holds no project's step name (Project-Agnostic Design). The only names in code are GitHub's own (`Set up job`, `Complete job`, `Post …`), already inside `runFailureCause`.

**The fixer reads runs in process, not through a new shell call.** `decision-in-process-read`: `scripts/check-shell-lines.sh` ratchets shipped shell lines, and growing `plot-host.sh runs-for-sha` would add a second `gh run view` per failed run. Slice 2 already put the jobs reading on the connector, so this slice only consumes it.

**The rule is synchronous over readings.** The controller reads the runs and passes them in. `runFailureCause` imports no port. Do not make the rule call the build port.

**Proposed answers to the plan's open questions are the defaults. Implement them, and name any departure in the PR body rather than choosing silently:**

- `question-rerun-bound`: one rerun for the first `runner` reading and one more after it, then the `ci-runner-failure` hold. #3868 needed two reruns.
- `question-rerun-spacing`: the second rerun waits `Checks wait` after the first rerun's `cleared` time, because a GitHub incident outlasts one rerun.
- `question-person-signal`: the hold reason and a run-log line only. No PR comment: it is a host write the fixer does not make today.
- `question-default-branch`: out of scope. Do not touch the default-branch refresh.
- `question-timeout-reading` and `question-validate-job` belong to slices 1 and 2 and are settled in their code.

### The record has one rerun per head today — this slice must change that

`FixerRerunSchema` (`packages/domain/src/entities/fixer-attempts.ts:101`) is documented "at most one per head", and `rerunOnHead` and `fixerRerunAnswer` read the first entry for a head (`reruns.find`). `ciRerunArm` answers `none('rerun-done')` once that entry is cleared, which then lets `ciRedArm` start a fixer. A second runner rerun needs the record and these readers to allow several entries per head and to read the latest. Settle before coding:

- Whether the schema needs a `FIXER_ATTEMPTS_VERSION` bump (`:11`, now 1). The schema is `.strict()`, so an older build refuses a record that carries a new field. Read `decodeFixerAttempts` and say in the PR which way you went and why.
- `scripts/check-state-declarations.sh` needs a `plot-state:` comment for the new `cause` field, in the style of the one above `FixerRerunAnswerSchema` (`:86`).
- The runner-rerun count per head comes from the record, not from memory in the tick. A crash or a failed write must never lead to a second call: keep the existing order, which writes `asked` before the call.

### Rules carried over unchanged

- **Absent is not false.** A missing, unreadable or unparseable record reads as the safe direction for its question: zero for the budget (`fixerAttemptsSpent`), a hold for in-flight (`fixerInFlight`). The rerun count follows the budget's direction only if a miscount costs one extra rerun, not a loop; where it can loop, read `unreadable` as hold.
- **Read the exit code, not the emptiness.** A `runsForSha` failure writes `failed` or `unaskable` with no call, as today.
- **An unrerunnable run holds the step.** A run with `conclusion: null` holds with no record, as `rerunFailedJobs` does now.
- **The index never says no.** The `ciChecks: failing` reading on the row only selects. The tick re-reads the runs before it acts.

### Done when

The plan has no `## Done when` list. The slice line is the specification: the fixer tick reruns a `cancelled` or `runner` run, records the cause on the rerun entry, spends no attempt on it, and holds as `ci-runner-failure` after the bound. Tests that a naive implementation would pass without:

- **Replay run 47238382825 attempt 1** (`gates` cancelled, `validate` failed in the aggregate step): the tick reruns, writes `cause: runner`, and `fixerAttemptsSpent(record, 'ci')` stays 0. This catches a rerun that still spends an attempt, and a `cancelled` run still skipped by the `failure`-only filter.
- **Replay attempt 2** (`board-integration` failed in "Install Playwright system packages"): the same answer. This catches a rule that reads the step name from code instead of the `Runner steps` value.
- **The same shape with `Runner steps` unset** answers `change` and starts a fixer. This catches a hardcoded step name.
- **A head with no job facts** (`unknown`) starts the fixer and spends one attempt.
- **Three runner reads on one head**: two reruns, then the hold `ci-runner-failure`, with `ci` attempts still 0 and the second rerun not before `Checks wait` after the first rerun's `cleared`. This catches an unbounded rerun loop and a missing spacing.
- **A `change` after a runner rerun** starts the fixer and spends exactly one attempt.
- **The hold reaches the board's PR row** by its reason word. Add a domain test on the reason; the board needs one browser test only if the label is computed in `.tsx`, and by `## The Layering Rule` it must not be.
- **The fixer prompt names the cause**, with a test on the text.

Plus: no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`); a changeset for `plot` with the description first and the `bumps:` block last, and a `plan:` line in it; `AGENTS.md` unchanged unless `CLAUDE.md` changes (then `./scripts/check-agents-md.sh --write`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. The `plot-host.sh` change accepts `cancelled` in an existing condition, so it should add no command. If it does, remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override.

Write new functions as arrows. The scope rule applies: a function you write is an arrow, a function you pass through stays as it is.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` on this slice's line in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists. Before a hand fix of a PR, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.

### Scope guard

This branch owns: `packages/fleet/src/shared/auto-fixer.ts`, `packages/domain/src/rules/{slice-pr-next,fixer-attempts,fixer-start}.ts`, `packages/domain/src/entities/fixer-attempts.ts`, the `rerun-failed` arm of `skills/plot/scripts/plot-host.sh`, the tests under `packages/domain/test/` and `packages/fleet/test/unit/auto-fixer.test.ts`, and one changeset. It does not own `run-failure-cause.ts`, the build adapters or `ShaRun` (slices 1 and 2, merged), and not the default-branch refresh. No other slice of this plan is in flight, and no other branch named `bug/a-runner-failure*` exists on origin at dispatch.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
