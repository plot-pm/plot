## Implementation brief — a-runner-failure-costs-no-correction (slice: Reading)

- **Plan (canonical):** docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3877 merged
- **Branch:** `bug/a-failed-run-reads-its-steps` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is slice 2 of 3. It waits on `bug/a-failed-run-names-its-cause` (Cause, PR #3878, merged: `runFailureCause` is on `main`). `bug/a-runner-failure-costs-no-correction` (Rerun) waits on this slice. Like slice 1, this slice changes no fixer behaviour: nothing decides on the new reading until slice 3.

### What to build

On 2026-12-04 PR #3868 spent its last of two CI correction attempts on run 47238382825, whose failures were the runner's. The fixer could not tell, because the run reading it asks for carries no jobs and no steps: `rerunFailedJobs` (`packages/fleet/src/shared/auto-fixer.ts:582`) calls `runsForSha`, and the fixer's build world (`auto-fixer.ts:981`) builds that port with `buildShell(...)` and no GitHub client, so it takes the shell route. `plot-host.sh runs-for-sha` prints `sha`, `workflow`, `status`, `conclusion`, `url` and `startedAt` per run and nothing else. `runFailureCause` (`packages/domain/src/rules/run-failure-cause.ts`) therefore answers `unknown` for every run the fixer can read today.

This slice makes `runsForSha` return, for each run on the head that concluded `failure` or `cancelled`, its jobs in the `ShaRun.jobs` shape that slice 1 already added to `packages/domain/src/entities/build.ts`: per job `name`, `conclusion`, `startedAt`, `completedAt`, `steps` (each step's conclusion) and `stepNames` (each step's name, same order), plus `exceededTimeLimit`. It makes the fixer's build world read through that route. The plan's Approach, slice 2, is the specification; this is orientation.

The work, in layering order:

- **Connector.** In `packages/domain/src/adapters/host/github-runs.ts`, `GhJob` carries no step, and `jobs(runId)` reads only name, status, conclusion, URL and times from `GET /actions/runs/{id}/jobs`. That endpoint already returns each job's `steps` with `name` and `conclusion`, so the step facts cost no extra request. Add them to `GhJob`.
- **Port result.** In `packages/domain/src/adapters/build/build-actions.ts`, `runsForShaInProcess` reads a run's jobs only where a declared `<workflow>/<job>` name points into it, and keeps only the failing job names (`failingJobNamesOf`). Add a read of the jobs of every run on the head that concluded `failure` or `cancelled`, and attach `jobs` to that run's entry. One jobs request per such run, none for a run that passed or is still going. Where the declared-name read already fetched a run's jobs, reuse that answer; never fetch one run twice.
- **Time-limit fact.** Set `exceededTimeLimit: true` on a cancelled job whose check-run annotations say it hit its own limit. See the first decision below.
- **Fixer world.** In `auto-fixer.ts` (`defaultFixerTickWorld.build`), build the connector with the in-process GitHub client. Find how the board and fleet construct a `GithubApi` for `buildFor` (`adapters/host/github-api.ts:204`, `githubApi(options)`; `build-resolve.ts:44` is the consumer) and reuse that, rather than writing a second construction.
- **Other connectors.** Jenkins, Bitbucket, `buildNone` and the fixture return no `jobs`. The rule answers `unknown` for them, and that is correct.

### Decisions the plan settles — do not re-derive them

**The fixer reads jobs through the in-process client, not through `plot-host.sh` (`[decision-in-process-read]`).** The plan marks this "to confirm in slice 2", and it is confirmed by two facts you can check. `scripts/check-shell-lines.sh` ratchets shipped shell, so growing `runs-for-sha` into a per-run `gh run view` loop must be paid for in the same change, and the in-process client already fetches jobs. And the in-process route is the one the connector already documents for jobs (`build-actions.ts` doc: "one `GET /actions/runs/{id}/jobs` per run"). Do not touch `plot-host.sh` in this slice; the singular `run-for-sha` arm (`plot-host.sh:4971`) reads step conclusions without names and stays as the worker loop uses it. If you find the shell route is needed after all, stop and report: it is the plan's one stated reason to change a helper script, and it needs a person's decision.

**The time-limit fact comes from annotations, scoped to cancelled jobs (`[question-timeout-reading]`, proposed option A).** The plan leaves this question open with option A proposed, so state your choice in the PR body. The measurement that rules out the alternative: `runWasTimedOut` (`rules/checks-verdict.ts:217`) floors elapsed time at `MIN_TIMEOUT_MS` (5 minutes, `:184`), and the `gates` job's cap is 4 minutes (`.github/workflows/ci.yml:1719`), so the fingerprint misses run 47236711883, where the annotation read "The job has exceeded the maximum execution time of 4m0s". Option B, a declared cap per job, is not reported by the API. Do not lower `MIN_TIMEOUT_MS`: its comment records measured supersessions at 53–91 s, and the worker loop depends on the floor. Read annotations only for a job that concluded `cancelled`, one request per such job, and match the sentence "has exceeded the maximum execution time". A failed annotation read leaves `exceededTimeLimit` unset, never `false`: absent is not false.

**A failed jobs read answers `unaskable`, never an empty list.** The existing code already does this for the declared-name read (`hostRefusal` and `inProcessRefusal`). Follow it for the new reads. A run whose jobs were not read carries no `jobs`, and the rule reads that as `unknown`, so the fixer keeps today's behaviour. An empty `jobs` array means "read and found none", a different fact from `undefined` (see the `ABSENT IS NOT EMPTY` note on `ShaRun.jobs`).

**Do not change `steps`, `runWasNotAcquired` or `runWasTimedOut`.** `steps` holds conclusion strings, the worker loop calls both rules (`packages/fleet/src/server/entry/worker-loop.ts:1198`), and their tests build that shape. Slice 1 added `name`, `stepNames` and `exceededTimeLimit` as optional fields beside it. Fill them; do not reshape.

**Skipped steps keep their place.** `steps[i]` and `stepNames[i]` must stay index-aligned for every step GitHub reports, including skipped ones (a `null` conclusion is a step that has no conclusion yet). `runFailureCause` returns `unknown` where the two lengths differ, so a connector that drops one array's entries silently turns every real answer into `unknown`.

Rules carried over from related work: absent is not false; read the exit code, not the emptiness; a refused read is `unaskable`, never an empty answer; the index never says no.

### Done when

The plan's `## Slices` entry for this branch is the specification: the build connector returns jobs and steps for a head's `failure` or `cancelled` runs, with a job-timeout fact, and the fixer's build world reads through it.

Lift these assertions, which a naive implementation passes without:

- **A replay of a recorded jobs response yields the shape `runFailureCause` answers `runner` for.** Use the recorded shapes in `packages/domain/test/run-failure-cause.test.ts` (runs 47238382825 attempts 1 and 2, 46899555051, 47236711883) as the target: build raw REST jobs payloads for them, pass them through the connector, and assert the rule's answer on the result. A connector test that only checks field names passes with `steps` and `stepNames` misaligned.
- **Request count.** For a head with one passed run, one failed run and one still-running run, exactly one jobs request is sent. For a cancelled job, one annotation request is sent; for a failed job, none. This catches a loop that fetches every run.
- **No double fetch.** A run that is both named by a declared `<workflow>/<job>` and failed is fetched once.
- **A refused jobs read answers `unaskable`** and records the refusal for `lastHostRefusal`; a refused annotation read leaves `exceededTimeLimit` undefined and the answer `answered`.
- **A run that passed or is still going carries no `jobs`.**
- **The shell route and the other connectors are unchanged.** A fixer world built with no client still answers, with runs and no jobs.

Plus: add a changeset with the description first and the `bumps:` block last, with `plan: docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md` in the block; the package is `plot`. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. `test:e2e` is CI's gate, not a local one.

Shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change, by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override.

Code gates: new functions in `packages/domain/src/` are arrow functions with TSDoc that states behaviour only; the reasoning belongs in the commit message and the plan. `scripts/check-*.sh` includes the one-place-reaches-a-process ratchet: a new `spawn` or `execFile` outside `adapters/` fails CI. The fixer world change must add none; the client is a request, not a process.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Do not commit a rebuilt board bundle; `scripts/check-no-bundle-diff.sh` refuses it.

### Scope guard

This branch owns:

- `packages/domain/src/adapters/host/github-runs.ts` and `packages/domain/src/adapters/build/build-actions.ts`, with their tests
- the `build` entry of `defaultFixerTickWorld` in `packages/fleet/src/shared/auto-fixer.ts`, and only that entry
- the changeset

Do not touch:

- `skills/plot/scripts/plot-host.sh` (see the first decision).
- `rules/run-failure-cause.ts`, `rules/checks-verdict.ts` and `MIN_TIMEOUT_MS`.
- `rerunFailedJobs`, `ciRerunArm`, `ciRedArm`, `fixer-attempts.ts` and the fixer-attempts record. Slice 3 owns them, including accepting a `cancelled` run in the rerun.

Slice 3 (`bug/a-runner-failure-costs-no-correction`) is not started, so no collision exists today. `auto-fixer.ts` is a large shared file: change only the `build` entry, so slice 3's edits to `rerunFailedJobs` in the same file merge cleanly. Open questions `[question-rerun-bound]`, `[question-rerun-spacing]`, `[question-person-signal]` and `[question-default-branch]` are out of scope here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
