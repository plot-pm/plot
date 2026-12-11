## Implementation brief — the-brief-indicator-ends-when-the-brief-lands

- **Plan (canonical):** docs/plans/2026-12-11-the-brief-indicator-ends-when-the-brief-lands.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4166 merged
- **Branch:** `bug/the-brief-indicator-ends-when-the-brief-lands` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the repo's review channel (`Review: pr`)

One slice, no slice above or below it, no `waits:` line.

### What to build

The board's brief indicator never ends and credits a run to the wrong branch (issue #1832, members #1427 and #1535). Four defects, one cause: the ask and its state file belong to a plan or to a last path segment, not to one full branch name.

- **M1.** `/api/implement` with no branch reaches `dispatchReading`, which takes `startableBranches(pulse, slug, new Set())[0]` (`packages/domain/src/rules/auto-dispatch.ts:647`). With A (brief present, unclaimed) and B (no brief) in one wave the writer re-briefs A and B never gets one.
- **M2.** `briefReading` (`packages/board/src/server/brief-ask-log.ts`) counts `askForBriefLogPath(repoRoot, planSlug)` for every branch. That log is written once per plan, so every brief-less sibling reads `askedAt`, and the log's mtime can hide a branch's `failed` reading.
- **M3.** `implementBranchStatePath` files are written by `markBoardRun` and `writeState` in `packages/fleet/src/shared/implement-run.ts` and removed nowhere. A recorded `1` stays on, and a `running <pid>` left by a killed board reads as failed for good.
- **L1.** `implementBranchStatePath` (`implement-run.ts:73-74`) and `briefReading` (`brief-ask-log.ts:159`) key on `branch.split('/').pop()`, so `feature/x` and `bug/x` in one plan share a file and a log.
- **#1535.** The writing-note browser test (`packages/board/test/integration/agents-tab.browser.test.ts`, around line 4366) builds its fixture with no `briefAskedAt` and asserts `toContain('working')`, which both the plain note and the aged note satisfy.

The plan is canonical; this brief is orientation. **File locations moved since the plan's line references:** the implement-run, brief-ask and brief-spent code lives in `packages/fleet/src/shared/` (`implement-run.ts`, `brief-ask.ts`, `brief-spent.ts`), not in `packages/board/src/server/`. `brief-ask-log.ts` and `implement.ts` stay in the board. Read each finding at its current place.

### The decisions the plan settles — do not re-derive them

- **A branchless start names a brief-less branch (`decision-pick-briefless`).** The route passes the missing-brief set into the reading. `dispatchReading` takes the first branch of `firstBrieflessBranch` (`auto-dispatch.ts:812`, already used by the auto-dispatch ask) where the caller supplies the set, and keeps `startableBranches(...)[0]` where it does not. A plan whose eligible branches all have briefs answers `nothing-startable`, with the detail naming that fact. The set comes from `findMissingBriefs` over `briefRefsOf`, the refs the auto-dispatch gate reads. The route calls it, as `/api/dispatch` does; the pulse gains no brief flag (the plan's recommendation on `question-brief-presence-in-reading`).
- **The board's ask records per branch.** `askForBrief` writes its log and its in-memory ask under the branch it names. `briefAskLogPaths` takes the full sanitised branch name for the board log. A plan-keyed `.plot-brief-<plan>.log` written before this change counts for no branch (recommendation on `question-old-ask-log`). Cost: one pass of `asked` on a brief-less branch after the upgrade. Rejected: recovering the branch from the old log's prompt, which is fragile and the plan allows it only where recoverable.
- **One key function, `branchKey(branch)`, in `packages/domain/src/rules`, replaces `/` with `--`.** `implementBranchStatePath` and the dispatch ask log both use it. A file under the old last-segment key is not read. The last segment cannot serve: `feature/x` and `bug/x` collide. Note `brief-spent.ts:43` also keys on the last segment; it is not named in the plan, so leave it and report it rather than widen the slice.
- **The indicator ends when the brief lands.** `briefReading` reports `none` for a branch whose brief exists on a brief ref, whatever its state file says. fleetd's auto-dispatch pass also removes that state file, beside the `brief-spent` removal (`packages/fleet/src/shared/auto-dispatch.ts`, around line 500). Both halves, because a board with no fleetd must still end the indicator (recommendation on `question-who-removes`). A dead `running <pid>` with no brief still reads failed: the run did not write one.
- **The reading is a domain value.** The rule that turns state file, logs and brief presence into `briefWriter` is an arrow function with behaviour-only TSDoc in `packages/domain/src/rules`. `brief-ask-log.ts` collects the readings and passes them in. A decision computed in the board file is the defect this repo's layering rule forbids.
- **Rules carried over:** absent is not false (a brief ref that failed to read is not "no brief" — an unread ref must not end an indicator or pick a branch as brief-less); branch on exit codes, not on whether stdout is empty; new functions are arrows; no new `Wave` vocabulary where `Slice` is meant.

### Done when

The plan's slice `tests:` list is the specification. Lifted assertions, each one a test that fails before the change:

- `packages/domain/test/auto-dispatch.test.ts`: `dispatchReading` with A briefed and B brief-less names B (a naive version still names A); with every branch briefed it answers no branch.
- `packages/board/test/unit/implement-brief-branch.test.ts`: a branchless POST over that pulse briefs B and starts no run for A.
- `packages/board/test/unit/brief-ask-log.test.ts`: an ask for B leaves sibling C with no `askedAt`; a failed state of B is not hidden by C's log; `feature/x` and `bug/x` keep two state files and two logs; a branch whose brief exists reads `none` with a dead `running` pid and with a recorded `1`.
- `packages/fleet/test/unit/auto-dispatch.test.ts`: the pass removes the state file of a branch whose brief it reads on origin and keeps the file of a branch without one.
- `packages/board/test/integration/agents-tab.browser.test.ts`: fixture gets `briefAskedAt: Date.now() - 45_000`; the test asserts `has been working for` and the formatted age, and a row without it shows the plain note. The plain note must fail the new assertion.

Plus the repo's gates: add a changeset for the change, description first and `bumps:` block last, package `plot` or `@plot-pm/board` (`./scripts/check-changeset-packages.sh`); do not commit generated bundles (`scripts/check-no-bundle-diff.sh`). Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file; if it does, pay for the growth in the same change by removing shell elsewhere or asking the domain through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the brief-aware branch of `dispatchReading` and the rule for the reading in `packages/domain/src/rules/` (new file plus `auto-dispatch.ts`); `branchKey` in the same directory; `packages/board/src/server/implement.ts`, `brief-ask-log.ts`; `packages/fleet/src/shared/implement-run.ts`, `brief-ask.ts`, `auto-dispatch.ts`; the five test files named above. It does not touch `brief-spent.ts`, the Agents tab components (the row's wording stays), `plot-*.sh` scripts, or plans and sprint files. No other slice of this plan exists. Verify at start with `/plot-pulse` which other branches hold `packages/fleet/src/shared/auto-dispatch.ts` or `implement-run.ts`; this brief does not know of any.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
