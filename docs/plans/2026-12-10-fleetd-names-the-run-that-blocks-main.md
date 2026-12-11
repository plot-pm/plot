# fleetd names the run that blocks main

> A main push run that never finishes blocks every merge into main, because main's push runs queue one at a time and the current tip's run waits behind it; fleetd logs only `default-branch check 'CI/validate' matched no run`, so it names the blocking run (id, old tip, age, the tip waiting behind it) in its tick and a domain rule places it under You › Unblock, and it cancels nothing.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #4129
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-10, jwloka, plan-PR #4131 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/fleetd-names-the-run-that-blocks-main`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- fleetd names a main push run that blocks the current tip: its id, its commit, its age in minutes, its URL and the tip waiting behind it. The tick line replaces `matched no run` for a tip whose run waits in the `main-push` concurrency group.
- fleetd writes the blocking run's facts to `.plot/state/main-run-blocking.json`. The board reads the file and the domain rule `mainRunBlocked` places the run under You › Unblock with the reason `main-run-blocked` once the run is older than `Checks wait`.
- `BuildPort` gains one read, `blockingRuns`, which lists the unconcluded runs of commits other than the asked one. fleetd asks it only for a head that reads `pending` with no declared check matched.
- fleetd cancels nothing. The cancel stays a person's action and its design is an open question.

<!-- Board impact: a new `main-run-blocked` reason in `delivery-placement.ts` and a row for it on the Delivery tab under You › Unblock. The plan format, the template, the helper scripts and the `docs/plans` layout do not change. -->

## Motivation

Issue #4129 measured on 2026-12-10: main's push run `48626337709` for tip `31bb0ab` started at 20:17 and at 21:40 three jobs (`board-integration`, `census-head`, `census-base`) were still `in_progress` with no runner assigned. The run for the current tip `ab7149c` stayed `pending` behind it for over an hour, main never settled, and six green, reviewed PRs refused `default-branch-unsettled`. fleetd logged `default-branch check 'CI/validate' matched no run for <sha>` for each new tip. A person cancelled the run at about 21:45 and the next run started at once. There is no reviewed PR for this ticket; the finding is an operator measurement.

Verified on `origin/main` at `e24a682b6` on 2026-12-10:

- **The three jobs have caps, and the caps do not apply.** `.github/workflows/ci.yml` sets `timeout-minutes: 37` on `board-integration` (`:1490`) and `timeout-minutes: 25` on `census-head` (`:887`) and `census-base` (`:1036`); all three run on `ubuntu-latest`. `timeout-minutes` bounds a job's execution, which starts when a runner takes the job. A job that has no runner has not started, so the cap does not run. GitHub's own figure for how long a job may queue for a hosted runner is not in the pages available here; `[question-queue-cap]` asks the slice to record it with its source.
- **No workflow-level bound exists.** `ci.yml` has no `timeout-minutes` above the jobs, and GitHub accepts none at the workflow level.
- **The run waits in `main-push` by design.** The concurrency block (`ci.yml:92-94`) groups a first attempt of a `main` push run under `main-push` with `cancel-in-progress: false`; the comment at `ci.yml:72` states that GitHub keeps the running run and one pending run. A hung running run therefore holds the group, and every newer tip's run stays pending behind it.
- **The reading reports the wait as `pending` and says nothing about the blocker.** `refreshDefaultBranch` (`packages/fleet/src/shared/default-branch-refresh.ts:395`) asks `build.runsForSha(branch, sha, checks)`. A pending run has created no jobs, so no `CI/validate` entry exists and `unmatchedChecks` returns the name (`:457`, the `matched no run` warning). `candidateRunsOf` (`packages/domain/src/rules/default-branch.ts`) reads the run-level row and answers `pending`.
- **The adapter drops the blocker before the rule sees it.** `runsForShaInProcess` (`packages/domain/src/adapters/build/build-actions.ts:116`) lists the branch's newest 20 runs through `githubRuns.list` and keeps only those of the asked sha (`runsForShaOf`, `packages/domain/src/rules/runs-for-sha.ts`). The listing already holds the old tip's `in_progress` run; the filter discards it.
- **Nothing bounds the pending wait.** `askedAt` moves on every answered ask, and a `pending` answer is an answer, so `defaultBranchRed` (`default-branch.ts:349`) and `mergeArm` (`packages/domain/src/rules/slice-pr-next.ts:669`) never read the reading as stale. `mergeArm` answers `default-branch-unsettled` (`:681`) for as long as `settled` is not green, with no word about why.
- **The Delivery tab has no reason for it.** `YOU_GROUP_OF` (`packages/domain/src/rules/delivery-placement.ts:221-244`) places `loose` and `unbooked` under `unblock`; no reason names a hung main run.

## Design

### Approach

- **`[decision-read]` The port gains `blockingRuns(branch, sha)`.** It lists the unconcluded runs (status other than `completed`) of commits other than `sha`, each with run id, commit, workflow, status, `startedAt` and URL. The in-process connector answers from the listing `runsForShaInProcess` already requests, so it costs no extra request when called with that listing. The script route gains a `plot-host.sh` arm with one `gh run list --branch` call. `plot-host.sh` stays the one place that calls `gh`. A connector for Jenkins and the `none` connector answer `unaskable`. The entity `BlockingRun` is new in `packages/domain/src/entities/build.ts`.
- **`[decision-ask-when]` fleetd asks only for a head that waits.** `refreshDefaultBranch` calls `blockingRuns` when the head reads `pending` and `unmatchedChecks` is non-empty, which is the `matched no run` case. A green, red or unknown head and a head whose declared check matched make no extra call.
- **`[decision-rule]` The domain decides what blocks.** `mainRunBlocked(runs, headSha, now, checksWaitMs)` in `packages/domain/src/rules/main-run-blocked.ts` answers `none` or `{ run, ageMs, headSha, blocking }`. A run is `blocking` when its commit is not the head, its status is `queued`, `in_progress`, `waiting` or `pending`, and its `startedAt` is older than `Checks wait`. A run with an unparseable or future `startedAt` is `blocking: false` and still named. The rule picks the oldest such run and returns the others' count. Arrow function, factual TSDoc.
- **`[decision-state]` One file, facts only.** fleetd writes `.plot/state/main-run-blocking.json` `{v, branch, headSha, runs: [{id, sha, workflow, status, startedAt, url}], askedAt}` through the writer that owns `default-branch.json`, and removes it when the head's runs match or no unconcluded run of another commit exists. The age and the verdict derive on every read. `default-branch.json` is not changed: its schema is `.strict()`, and an older reader that fails to parse it holds nothing, which would lift the red hold. `decodeMainRunBlocking` returns null for a missing, unparseable or other-version file.
- **`[decision-tick-line]` The tick names the run.** The line reads `plot-fleetd: main's CI run <id> for <sha7> has run <n> min; the tip <sha7> waits behind it (<url>)`, printed once per run id and not on every beat. A `matched no run` warning for a tip with a named blocker is not printed.
- **`[decision-row]` The Delivery tab shows it as a domain property.** `YouReason` gains `main-run-blocked`, placed under `unblock` in `YOU_GROUP_OF`, with its reason text from `mainRunBlocked` (`main's CI run <id> has run <n> min; the current tip waits behind it`). The board's estate reads the file beside `default-branch.json` (`packages/board/src/server/estate.ts:170`). A row shows only where `blocking` holds, so a run inside `Checks wait` is not a row. Row text and disabled states come from the rule, never from the component.
- **`[decision-no-cancel]` fleetd cancels nothing in this slice.** The cancel is destructive to CI work, and a run that looks hung may be a slow run on a busy runner. A person cancels at the run's URL, as on 2026-12-10, and the row names that URL. The cancel's design, risk and bound are in `[question-cancel]`.
- **`[decision-workflow-untouched]` `ci.yml` does not change.** The three jobs have caps already, and a cap cannot bound a job that has no runner. Adding `cancel-in-progress: true` to `main-push` is rejected: the comment at `ci.yml:78-83` measured a median gap of 1.9 min between pushes against a 19.9 min run, so a head would almost never conclude.

### Open Questions

- [ ] `[question-cancel]` Does fleetd cancel a main push run whose commit is no longer main's head once a newer tip's run waits behind it? Risk: a cancelled run concludes `cancelled`, which `candidateRunsOf` reads as `unknown` and which settles nothing, so the old commit's own verdict is lost; the newer tip's run covers its changes, and `settleBehindHead` walks ancestors. A cancel is reversible by a re-run. Bound if built: the run is older than `Checks wait`; its commit differs from the remote tip; a run for the tip is pending; the workflow is a declared check; one cancel per run id, recorded in a state file; `PLOT_UNATTENDED` agents never cancel; off unless a `## Plot Config` key enables it, as `Release hold` is. Recommendation: ship the naming first, count on the next real hang how often the cancel was the fix, and plan the cancel as a person's button through a controller (`plot-ask.mjs`) before any automatic form, because it is the first CI write besides a re-run.
- [ ] `[question-queue-cap]` What does GitHub do with a hosted-runner job that no runner takes: how long does it queue, and what does the run read afterwards? The slice records the figure with its source in the TSDoc of `mainRunBlocked`. Recommendation: the age bound stays `Checks wait` whatever the answer, because a person's patience is the bound that matters for merges.
- [ ] `[question-runner-less-job]` The three jobs were `in_progress` with no runner. Does the run's job list show them, so the row can name the jobs (`board-integration`, `census-head`, `census-base`) and not only the run? Recommendation: name the run only; one `GET /actions/runs/{id}/jobs` per blocker is a second request for a nicety.
- [ ] `[question-other-hosts]` Bitbucket Pipelines and Jenkins can block a tip the same way. Recommendation: this slice answers `unaskable` for them and says so in the row's absence; a Jenkins queue read is its own plan.

## Slices

### fleetd names the main run that blocks the tip

- `bug/fleetd-names-the-run-that-blocks-main` — the port's `blockingRuns` read, the `mainRunBlocked` rule, the `main-run-blocking.json` file written by the default-branch refresh, the tick line, and the `main-run-blocked` You › Unblock reason with its row <!-- builds: BlockingRun in packages/domain/src/entities/build.ts, blockingRuns in packages/domain/src/ports/build.ts with the build-actions, build-none, build-jenkins and build-fixture adapters and a plot-host.sh arm, mainRunBlocked in packages/domain/src/rules/main-run-blocked.ts, decodeMainRunBlocking and its writer beside the default-branch file, the call and the tick line in packages/fleet/src/shared/default-branch-refresh.ts, main-run-blocked in packages/domain/src/rules/delivery-placement.ts, the estate read in packages/board/src/server/estate.ts --> <!-- tests: tests that fail before the change. packages/domain/test/rules/main-run-blocked.test.ts: a run of another commit, in_progress, older than the bound is blocking and names id, commit and age (fails before: the export is missing); the head's own run is never blocking; a concluded run is never blocking; a run inside the bound is named with blocking false; an unparseable startedAt is named with blocking false; with two blockers the oldest is named and the count is two. packages/domain/test/adapters/build-actions.test.ts: blockingRuns over a listing with the head's pending run and an old tip's in_progress run answers the old run and makes no request beyond the listing. packages/fleet/test/unit/default-branch-refresh.test.ts: a head whose run is pending with no declared check matched and an old tip's run in_progress writes main-run-blocking.json and warns once with the id, both shas and the minutes, and warns no matched-no-run line (fails before: only the matched-no-run line is printed); a head whose declared check matched makes no blockingRuns call; a green head removes the file. packages/domain/test/rules/delivery-placement.test.ts: a blocking reading places main-run-blocked under unblock and a non-blocking one places nothing. packages/board/test: the Delivery tab shows the row with the run id and age at 375 px with no overflow. test/reconcile: plot-host.sh's runs-active arm lists only unconcluded runs of other commits --> → TBD → #4136

## Notes

Created on 2026-12-10 from issue #4129. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The port read, the rule, the file and the row are one behaviour, and each needs the others to be tested end to end.

Design direction from the issue is adjusted in two places. The issue lists `timeout-minutes` as the first remedy; all three hung jobs already carry one and it does not apply to a job without a runner (`[decision-workflow-untouched]`). The issue's optional cancel becomes an open question with its risk and bound, because it is a write to CI and the plan keeps this slice to naming.

**Docs to update:** the TSDoc of `mainRunBlocked`, `blockingRuns` and the default-branch refresh; the CLAUDE.md paragraph "One hold reads a non-terminal answer, and the exception is its reversibility", which must say that a `pending` head can hold main for longer than `Checks wait` and that fleetd names the blocking run; the `plot-host.sh` row in `skills/plot/scripts/README.md` for the new arm.

**Proposed MoSCoW tier:** Should.
