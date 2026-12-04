## Implementation brief — a-runner-failure-costs-no-correction (slice: Cause)

- **Plan (canonical):** docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3877 merged
- **Branch:** `bug/a-failed-run-names-its-cause` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is slice 1 of 3 and waits on nothing. `bug/a-failed-run-reads-its-steps` (Reading) and `bug/a-runner-failure-costs-no-correction` (Rerun) wait on it in heading order. This slice changes no runtime behaviour: nothing calls the new rule until slice 3.

### What to build

On 2026-12-04 PR #3868 spent its last of two CI correction attempts (`FIXER_ATTEMPTS_BUDGET`, `packages/domain/src/rules/fixer-attempts.ts:5`) on run 47238382825, whose failures were the runner's: a `gates` job cancelled after 9 minutes, then `board-integration` failing in "Install Playwright system packages" with both tries timed out. The head passed on the third attempt with no code change. The fixer cannot tell a runner failure from a failure in the change, because no rule reads a failed run's job and step names.

This slice adds that rule: `runFailureCause(runs, readings)` in `packages/domain/src/rules/`, answering `runner`, `change` or `unknown` for the runs of one head. The plan's Approach, slice 1, defines the three answers. Build on the two rules already in `rules/checks-verdict.ts`: `runWasNotAcquired` (`:158`) answers the "ran 0 steps" case, and `runWasTimedOut` (`:217`) answers the cap case. The rule is synchronous over values, as the rest of the domain is: it reads no config and spawns nothing. The caller passes the runner-step names in as a reading.

The slice also does four smaller things:

- Extend the entity. `ShaRun.jobs` in `packages/domain/src/entities/build.ts:147` carries per job only `conclusion`, `startedAt`, `completedAt` and `steps: (string | null)[]`, which holds each step's conclusion and no name. The rule needs the job's name and each step's name.
- Declare the `Runner steps` key in this repository's `## Plot Config` in `CLAUDE.md`, with `Install Playwright system packages` as its value.
- Regenerate the mirror with `./scripts/check-agents-md.sh --write`.
- Document the key where the other keys are documented.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**`unknown` keeps today's behaviour (`[decision-unknown-keeps-today]`).** A reading with no job or step facts answers `unknown`, and `unknown` later spends an attempt as it does now. A missing reading must never free a rerun loop. This is the same rule `runWasNotAcquired` already holds: absent `jobs` is not "no steps" (#1295). Test it with `jobs: undefined` and with `jobs: []`, which are different facts.

**Runner steps beyond GitHub's own come from config, never from a name in code (`[decision-runner-steps-config]`).** GitHub's own steps are `Set up job`, `Complete job` and any step named `Post …`. Plot holds no project's step name (Project-Agnostic Design in `CLAUDE.md`). A literal `Install Playwright system packages` in `packages/` is the failure this decision exists to prevent.

**`runWasTimedOut` cannot be reused as it stands.** It floors elapsed time at `MIN_TIMEOUT_MS` (5 minutes, `checks-verdict.ts:184`), and the `gates` job's cap is 4 minutes (`.github/workflows/ci.yml:1719`). It misses run 47236711883, where `gates` hit "The job has exceeded the maximum execution time of 4m0s" twice. The plan's `[question-timeout-reading]` proposes reading the job's annotations (option A, slice 2) as the time-limit fact. So the rule here takes a per-job time-limit fact as a reading, and does not extend the 5-minute fingerprint. Do not lower `MIN_TIMEOUT_MS`: its comment records measured supersessions at 53–91 s, and the worker loop depends on the floor.

**`runner` needs every failed or cancelled job to be runner-caused, and one job in a non-runner step makes the run `change`.** This follows `runWasNotAcquired`'s "every failed job, not any one": a run with one job that never started and one that ran a test and failed is a real failure.

**The shape change must not break `steps`.** `runWasNotAcquired` and `runWasTimedOut` read `steps` as conclusion strings, the worker loop calls both (`packages/fleet/src/server/entry/worker-loop.ts:1198`), and their tests build that shape. The plan says only that "the rule's entity gains what it needs". Prefer additive optional fields, a job `name?` and a step-name reading alongside `steps`, over changing `steps` to objects. Whichever shape you pick, the existing tests for both rules must pass unchanged. State the choice in the PR body.

**Settle `[question-validate-job]` in this slice.** The aggregate `validate` job fails in "Require the selected jobs" whenever another job fails. The rule ignores a job whose only failed step is that aggregate step, when another failed job carries the cause. The plan leaves the name to `Runner steps` or a second key. Pick one, record it in the plan's Notes through the PR, and cover it with a test on run 47238382825 attempt 1, where `gates` was cancelled and `validate` failed only in the aggregate step. Ignoring `validate` in that run must not turn an all-aggregate failure, with no other failed job, into `runner`.

Rules carried over from related work: absent is not false; read the exit code, not the emptiness; a missing reading never answers a verdict.

### Done when

The plan's `## Slices` entry for this branch is the specification: the rule, the entity fields it reads, the `Runner steps` key, and unit tests over the four recorded runs (47238382825 attempts 1 and 2, 46899555051, 47236711883).

Lift these assertions, which a naive implementation passes without:

- **Each of the four runs, replayed as a recorded shape, answers `runner`.** Record the job and step shapes as fixtures from the runs' real conclusions. Do not invent shapes.
- **A run where a test step fails answers `change`**, including when a runner-step failure is also present. A rule that answers `runner` on any runner-step failure passes the four recordings and still frees a rerun on broken code.
- **No job facts answers `unknown`**, for `undefined` and for `[]`.
- **A step named `Post …` and a step listed in `Runner steps` read as runner steps; the same name unlisted reads as `change`.** This catches a hardcoded Playwright name.
- **A runner step that fails after another step already failed does not read `runner`.** The plan says "before any other step failed".
- **The rule is a domain arrow function with TSDoc that states behaviour only.** Arrow functions are required in `packages/domain/src/` (`CLAUDE.md`, "The Domain Package"), and the CI check greps there. Put reasoning in the commit message and the plan, not in comments.

Plus: add a changeset with the description first and the `bumps:` block last, with `plan: docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md` in the block; the package is `plot`. `scripts/check-state-declarations.sh` needs no change in this slice, because the new record field belongs to slice 3. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. `test:e2e` is CI's gate, not a local one.

Shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change, by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Do not commit a rebuilt board bundle; `scripts/check-no-bundle-diff.sh` refuses it.

### Scope guard

This branch owns:

- the new rule file and its test under `packages/domain/`
- the `ShaRun.jobs` fields in `packages/domain/src/entities/build.ts`
- the `Runner steps` entry in `CLAUDE.md`, the regenerated `AGENTS.md`, and its docs row
- the changeset

Do not touch:

- `packages/domain/src/adapters/` or `skills/plot/scripts/plot-host.sh`. Slice 2 reads jobs and steps there.
- `packages/fleet/src/shared/auto-fixer.ts`, `slice-pr-next.ts` and the fixer-attempts record. Slice 3 owns them.
- `MIN_TIMEOUT_MS`, `runWasNotAcquired` and `runWasTimedOut` behaviour.

The other two branches of this plan are not started, so no collision exists today. Open questions `[question-default-branch]` and `[question-person-signal]` are out of scope here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
