## Implementation brief — fleetd-names-the-run-that-blocks-main

- **Plan (canonical):** `docs/plans/2026-12-10-fleetd-names-the-run-that-blocks-main.md` on `main`
- **Approved:** 2026-12-10, jwloka, plan-PR #4131 merged
- **Branch:** `bug/fleetd-names-the-run-that-blocks-main` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, no waits. Nothing above or below it in the plan.

### What to build

On 2026-12-10 (#4129) main's push run `48626337709` for tip `31bb0ab` stayed `in_progress` for 83 minutes with three jobs holding no runner. The run for the current tip `ab7149c` stayed `pending` behind it in the `main-push` concurrency group. Six green, reviewed PRs refused `default-branch-unsettled`, and fleetd printed only `default-branch check 'CI/validate' matched no run for <sha>` per tip. A person found the blocker by hand and cancelled it. The fix: fleetd names the blocking run, writes its facts to a state file, and the Delivery tab shows a row under You › Unblock. fleetd cancels nothing.

Build on what exists:

- `refreshDefaultBranch` (`packages/fleet/src/shared/default-branch-refresh.ts`, the `runsForSha` ask near `:428` and the `matched no run` warning near `:456`) is where the new read and the tick line go.
- `runsForShaInProcess` (`packages/domain/src/adapters/build/build-actions.ts`) already lists the branch's newest 20 runs and filters to the asked sha through `runsForShaOf` (`rules/runs-for-sha.ts`). The old tip's `in_progress` run is in that listing and is dropped by the filter. `blockingRuns` reads the same listing, so the in-process connector makes no request beyond it.
- `BuildPort` is `packages/domain/src/ports/build.ts`. Adapters: `build-actions`, `build-none`, `build-jenkins`, `build-fixture`. The script route is `plot-host.sh`'s `runs)` arm; add one arm with one `gh run list --branch` call there and nowhere else (`scripts/check-host-cli-callers.sh` gates it).
- The board reads `default-branch.json` in `packages/board/src/server/estate.ts` (near `:170`); the new file is read beside it.
- `YOU_GROUP_OF` in `rules/delivery-placement.ts` places `loose` and `unbooked` under `unblock`; `main-run-blocked` joins them.

### Decisions the plan settles — do not re-derive them

**`ci.yml` does not change.** The three hung jobs already carry `timeout-minutes` (25, 25, 37). `timeout-minutes` bounds a job's execution, which starts when a runner takes it, so a job with no runner never starts the clock. The issue's first remedy therefore cannot bound this. `cancel-in-progress: true` on `main-push` is rejected: `ci.yml:78-83` measured a 1.9 min median gap between pushes against a 19.9 min run, so a head would almost never conclude. Do not touch the workflow.

**fleetd cancels nothing.** A cancel is the first CI write besides a re-run, and a run that looks hung may be a slow run on a busy runner. A cancelled run concludes `cancelled`, which `candidateRunsOf` reads as `unknown`, so the old commit's verdict is lost. The row names the run's URL and a person cancels there. `[question-cancel]` stays open in the plan; do not build any cancel arm, config key or state file for it.

**The read is asked only for a waiting head.** Call `blockingRuns` only when the head reads `pending` and `unmatchedChecks` is non-empty. A green, red or unknown head, and a head whose declared check matched, make no extra call. A naive version that calls it every beat spends host budget every beat.

**`default-branch.json` is not changed.** Its schema is `.strict()`. A reader on an older version that fails to parse it holds nothing, which lifts the red hold. New facts go in a new file, `.plot/state/main-run-blocking.json` `{v, branch, headSha, runs: [{id, sha, workflow, status, startedAt, url}], askedAt}`, written by the writer that owns `default-branch.json`. It holds facts, never a verdict: age and `blocking` derive on every read (CLAUDE.md, *Answers, never verdicts*). `decodeMainRunBlocking` returns null for a missing, unparseable or other-version file, and null reads as no row, never as an empty one. Remove the file when the head's runs match or no unconcluded run of another commit exists.

**The domain decides what blocks.** `mainRunBlocked(runs, headSha, now, checksWaitMs)` in `rules/main-run-blocked.ts` answers `none` or `{ run, ageMs, headSha, blocking }`. A run is `blocking` when its commit is not the head, its status is `queued`, `in_progress`, `waiting` or `pending`, and `startedAt` is older than `Checks wait`. An unparseable or future `startedAt` is `blocking: false` and still named — absent is not false. With several, name the oldest and return the count of the others. The row's text and its disabled states come from this rule, never from `.tsx`.

**The tick line prints once per run id.** `plot-fleetd: main's CI run <id> for <sha7> has run <n> min; the tip <sha7> waits behind it (<url>)`. Not every beat. For a tip with a named blocker the `matched no run` warning is not printed. Where no blocker is named it still is.

**Other hosts answer `unaskable`.** Jenkins and the `none` connector answer `unaskable` for `blockingRuns`, and the row is absent for them. A Jenkins queue read is its own plan.

**The row names the run only.** `[question-runner-less-job]` recommends no `GET /actions/runs/{id}/jobs` call per blocker. Name the run, not the jobs.

**`[question-queue-cap]` is yours to record.** Find GitHub's documented figure for how long a hosted-runner job may queue and what the run reads afterwards. Put the figure with its source in the TSDoc of `mainRunBlocked`. If the pages say nothing, write that and keep `Checks wait` as the bound.

### Rules carried over unchanged

- **Absent is not false; read the exit code, not the emptiness.** An `unaskable` or failed `blockingRuns` read leaves the file as it was and writes no row. It never removes the file and never reads as no blocker.
- **The layering rule.** The controller calls the domain; only an adapter reaches `plot-host.sh`. `refreshDefaultBranch` calls the port, never `spawn`. The CI spawn ratchet (*One place reaches a process*, `allowed=28`) must not grow.
- **No credential in any line or file.**
- **The domain style.** Arrow functions, factual TSDoc (what it returns, how it fails), no history in comments. Reasoning belongs in the commit message.
- **No hidden UI.** The row shows where `blocking` holds; a run inside `Checks wait` is no row. Content stays inside its card at 375 px.

### Done when

The plan's tests list in its `<!-- tests: -->` comment on the slice is the specification. Assertions that exist because a naive implementation would pass without them:

- **A head's own run is never blocking, and a concluded run is never blocking.** A rule that lists every run of another commit passes the happy path and fails these.
- **A run inside `Checks wait` is named with `blocking: false`, and an unparseable `startedAt` likewise.** Catches a rule that treats absence as age zero or as old.
- **With two blockers the oldest is named and the count is two.**
- **`blockingRuns` over a listing holding the head's pending run and an old tip's `in_progress` run answers the old run and makes no request beyond the listing.** Catches a second `gh` call.
- **A head whose declared check matched makes no `blockingRuns` call; a green head removes the file.** Catches the call every beat and a stale file.
- **The tick prints the named line once, and no `matched no run` line, for a blocked tip.** Fails before the change because only the old line prints.
- **Delivery tab, 375 px:** the row shows run id and age with no overflow.
- **`plot-host.sh` arm:** `test/reconcile` proves it lists only unconcluded runs of other commits.

Plus the repo gates: a changeset (`plot`, description first, `bumps:` block last); `skills/plot/scripts/README.md` row for the new `plot-host.sh` arm (`scripts/check-helper-table.sh`); the `CLAUDE.md` paragraph *One hold reads a non-terminal answer, and the exception is its reversibility* says a `pending` head can hold main longer than `Checks wait` and that fleetd names the blocking run, then `./scripts/check-agents-md.sh --write`. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base: the new `plot-host.sh` arm grows shell, so remove an equal number of commands elsewhere in the same change, or keep the arm to the one `gh` call. It counts commands, not lines, and has no override. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in `CI suites` run in CI; a failure there comes back as a correction. Do not run `test:e2e` locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/entities/build.ts`, `ports/build.ts`, `adapters/build/*`, `rules/main-run-blocked.ts`, `rules/delivery-placement.ts`, the file's decoder and writer beside `default-branch.json`, `packages/fleet/src/shared/default-branch-refresh.ts`, `packages/board/src/server/estate.ts` and the Delivery row, `skills/plot/scripts/plot-host.sh`, its README row, the `CLAUDE.md` paragraph and the changeset, plus their tests.

In flight at dispatch: `idea/main-takes-a-second-merge-before-the-first-settles` (#4132, a plan PR on the same merge-and-settle territory; it adds a plan file, not code) and `bug/the-review-nits-of-october-are-fixed-board` (#4125, touches the board). Check `git diff origin/main...` against both before the push; a collision in `estate.ts` or `delivery-placement.ts` is the likely one.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
