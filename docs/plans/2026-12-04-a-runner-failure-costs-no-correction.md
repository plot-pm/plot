# A runner failure costs no correction attempt

> fleetd's fixer reruns a CI run that failed in a runner or setup step, or hit its own time limit, and spends a CI correction attempt only on a failure in a test or gate step.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3876
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3877 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/a-failed-run-names-its-cause`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-failed-run-reads-its-steps`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-runner-failure-costs-no-correction`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- fleetd's fixer no longer spends a CI correction attempt on a run that failed before any test ran or that hit its own `timeout-minutes`. It reruns such a run, and a person hears about a run that fails the runner's way again.

<!-- Board impact: none for the plan format, template or docs/plans layout. Slice 3 adds a hold reason that the board's PR row shows; slice 2 changes a helper script (`plot-host.sh`) only if the shell route is kept (see decision-in-process-read). -->

## Motivation

A slice PR has two CI correction attempts (`FIXER_ATTEMPTS_BUDGET = 2`, `packages/domain/src/rules/fixer-attempts.ts:5`). fleetd spends one on every red CI head it starts a fixer for, whatever made the run red. On 2026-12-04 PR #3868 spent its last attempt on run 47238382825, whose failures were the runner's:

- Attempt 1 (00:44 UTC) ended `cancelled`: the `gates` job was cancelled after 9 minutes, and `validate` failed in "Require the selected jobs".
- At 02:35 the fixer tick asked for a rerun and recorded `no-failed-run` (`.plot/state/fixer-attempts/3868.json`), because no run on the head had concluded `failure`. It then started a fixer and recorded a `ci` attempt.
- Attempt 2 (02:59 UTC) failed in `board-integration`, step "Install Playwright system packages" (both of the step's tries timed out), and `validate` failed again.
- Attempt 3 (05:00 UTC) passed with no code change, and the PR merged at 06:43.

The same Playwright step timed out on `main` at `fb96528ae` (run 46899555051, 2026-12-02), and the `gates` job hit its `4m0s` limit twice on `main` at `e75cdb131` (run 47236711883, annotation "The job has exceeded the maximum execution time of 4m0s").

## Design

### What the fixer reads today

Measured on `origin/main` at `ae1520e6d`:

- **The selection.** `ciRerunArm` (`packages/domain/src/rules/slice-pr-next.ts:392-406`) answers a `rerun` step once per head where the PR index row reads `ciChecks: failing` on its head. `ciRedArm` (`:365-374`) then answers a `fixer` step with `ci-red` evidence once the rerun is `done` or `unseen`. Both read only the row's `ciChecks`, `checksSha` and `headSha`, and the fixer reading from `fixerReadingOf` (`rules/fixer-attempts.ts:163-175`).
- **The rerun.** `rerunFailedJobs` (`packages/fleet/src/shared/auto-fixer.ts:590-615`) calls `runsForSha`, holds while any run has `conclusion: null` (`:595`), writes `no-failed-run` where no run concluded `failure` (`:601`), and otherwise records `asked` and calls `rerunFailed`. `plot-host.sh rerun-failed` reruns only runs whose conclusion is `failure` (`skills/plot/scripts/plot-host.sh:4985-4987`). A `cancelled` run is never rerun, which is the #3868 path.
- **The run reading.** The fixer's build world calls `buildShell(...).runsForSha` (`auto-fixer.ts:993-997`), the shell route. `plot-host.sh runs-for-sha` returns `sha`, `workflow`, `status`, `conclusion`, `url` and `startedAt` per run (`plot-host.sh:4942-4950`), and no jobs or steps. The in-process route (`packages/domain/src/adapters/build/build-actions.ts:85-123`) reads a run's jobs only for a declared `<workflow>/<job>` name, and keeps only failing job names (`failingJobs`, `:16-20`, `:107-109`). `GhJob` (`packages/domain/src/adapters/host/github-runs.ts:20-27`) carries no step. The singular `run-for-sha` reads step conclusions without step names (`plot-host.sh:4971`). No route reads check-run annotations.
- **The evidence.** The fixer prompt gets the row's `failing_checks` names and the rerun answer (`auto-fixer.ts:699`, `packages/domain/src/rules/fixer-start.ts:100-118`). The attempt records the head SHA as its `runId` (`auto-fixer.ts:622-627`).
- **Existing runner rules.** `runWasNotAcquired` (`packages/domain/src/rules/checks-verdict.ts:158`) reads a run whose every failed or cancelled job ran 0 steps; `runWasTimedOut` (`:217`) reads a cancelled job with the cap fingerprint that ran at least `MIN_TIMEOUT_MS` (5 minutes, `:184`). The worker loop uses both (`packages/fleet/src/server/entry/worker-loop.ts:1198`); the fixer uses neither. `runWasTimedOut` misses the `gates` timeout, because its cap (4 minutes, `.github/workflows/ci.yml:1719`) is below the 5-minute floor.
- **The workflow.** "Install Playwright system packages" (`ci.yml:1616-1635`) tries `install-deps` twice under `timeout 3m` with a step cap of 7 minutes, and prints `::warning::Install Playwright system packages attempt N failed or timed out` per failed try.

### Approach

Three slices, in the layering order controller → domain → port ← adapter.

1. **A domain rule names the cause of a failed run.** `runFailureCause(runs, readings)` in `packages/domain/src/rules/` answers `runner`, `change` or `unknown` for the runs of one head. `runner` holds where every failed or cancelled job either ran 0 steps (`runWasNotAcquired`), or failed or was cancelled in a step listed as a runner step before any other step failed, or ended by its own time limit with no failed step. `change` holds where any job failed in a step that is not a runner step. `unknown` holds where the reading carries no job or step facts; the fixer then keeps today's behaviour. The runner steps are GitHub's own setup and teardown steps (`Set up job`, `Complete job`, steps named `Post …`) plus the names a new `## Plot Config` key, `Runner steps`, declares. Plot holds no project's step name (Project-Agnostic Design); this repository declares `Install Playwright system packages`. The rule's entity gains what it needs: per job its name, and per step its name and conclusion. Unit tests replay the four runs above as recorded shapes.
2. **The connector reads a failed run's jobs and steps.** For a run on the head that concluded `failure` or `cancelled`, `runsForSha` returns its jobs with job name, conclusion, start and end, and each step's name and conclusion. That is one jobs request per such run, and none for a run that passed or is still going. A job-timeout fact comes either from the job's annotations or from the timing fingerprint; see question-timeout-reading. A connector that cannot read jobs (Jenkins, Bitbucket, the fixture) returns none, and the rule answers `unknown`.
3. **The fixer reruns a runner failure and spends no attempt on it.** The rerun step accepts a `cancelled` run as well as a `failure` run, in `rerunFailedJobs` and in `plot-host.sh rerun-failed`. Before a `fixer` step on `ci-red`, the tick reads the head's runs and asks `runFailureCause`. On `runner`, the tick reruns the failed jobs and records the rerun with `cause: runner`, and records no attempt. After the bound in question-rerun-bound, a further `runner` answer holds the PR with the reason `ci-runner-failure`, writes a run-log line, and leaves the attempt budget whole; the board shows the hold on the PR row, so a person reruns or investigates. On `change` or `unknown`, the fixer starts as today and spends one attempt. The fixer prompt names the cause it read.

The rule stays synchronous over readings (the domain takes readings as values); the controller in `auto-fixer.ts` reads the runs through the build port and passes them in.

### Decisions

- `[decision-unknown-keeps-today]` A reading with no job facts answers `unknown`, and `unknown` spends an attempt as today. A missing reading never frees a rerun loop.
- `[decision-runner-steps-config]` Runner steps beyond GitHub's own come from the `Runner steps` config key, not from a name in code.
- `[decision-in-process-read]` Proposed: the fixer reads runs through the resolved build connector with the in-process GitHub client, which already fetches jobs, rather than growing `plot-host.sh runs-for-sha`. `scripts/check-shell-lines.sh` ratchets shipped shell lines, and the shell route would add a second `gh run view` per failed run. To confirm in slice 2.

### Open Questions

- [ ] `[question-rerun-bound]` How many runner reruns per head? Proposed: one rerun for the first `runner` reading and one more after it, then the `ci-runner-failure` hold. #3868 needed two reruns (attempts 2 and 3). Each rerun costs runner minutes for the failed jobs and their dependents (`board-integration` alone ran 16 minutes in attempt 3).
- [ ] `[question-rerun-spacing]` Should a second runner rerun wait? A GitHub incident lasts longer than one rerun. Proposed: the second rerun waits `Checks wait` after the first rerun's `cleared` time.
- [ ] `[question-timeout-reading]` How does the reading know a job hit its own time limit? Option A: read the check run's annotations for a cancelled job (one more request per cancelled job), and match "has exceeded the maximum execution time". Option B: extend `runWasTimedOut`'s fingerprint with the job's declared cap, which the API does not report. Proposed: A, scoped to cancelled jobs only.
- [ ] `[question-person-signal]` Is a board hold reason enough for a person to hear about a repeated runner failure, or should the tick also write a PR comment? Proposed: the hold reason and a run-log line only; a PR comment is a host write the fixer does not make today.
- [ ] `[question-default-branch]` The same classification would stop a runner failure on `main` from reading red and holding every merge (run 46899555051). Proposed: out of scope here; a follow-up plan can call `runFailureCause` from the default-branch refresh.
- [ ] `[question-validate-job]` The aggregate `validate` job fails in "Require the selected jobs" whenever another job fails. Proposed: the rule ignores a job whose only failed step is that aggregate step when another failed job carries the cause; the name comes from `Runner steps` or a second key. To settle in slice 1.

## Slices

### Cause

- `bug/a-failed-run-names-its-cause` — domain rule `runFailureCause` over a head's runs, the entity fields it reads (job name, step name and conclusion), the `Runner steps` config key, and unit tests over the four recorded runs (47238382825 attempts 1 and 2, 46899555051, 47236711883). <!-- builds: runFailureCause, a domain rule naming a failed run's cause --> → #3878

### Reading

- `bug/a-failed-run-reads-its-steps` — the build connector returns jobs and steps for a head's `failure` or `cancelled` runs, with a job-timeout fact; the fixer's build world reads through it. <!-- builds: per-step job reading on runsForSha --> → #3889

### Rerun

- `bug/a-runner-failure-costs-no-correction` — the fixer tick reruns a `cancelled` or `runner` run, records the cause on the rerun entry, spends no attempt on it, and holds as `ci-runner-failure` after the bound. <!-- builds: ci-runner-failure hold in the fixer tick --> → #3895

## Notes

- 2026-12-04: Proposed tier for the next sprint (none exists yet): **Should**. The fault costs a PR its correction budget and an agent run on correct code, and a person's rerun works around it. Slice order is the dependency order; slice 1 alone changes no behaviour.
- `FIXER_ATTEMPTS_BUDGET` is a constant in code, not the `Correction budget` config key (which bounds the worker loop's own corrections); both read 2 today.
- The fixer-attempts record gains a field on its rerun entry; `scripts/check-state-declarations.sh` needs a `plot-state:` comment for it.
