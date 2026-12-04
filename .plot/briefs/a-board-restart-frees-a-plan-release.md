## Implementation brief — a-stopped-release-leaves-a-record (slice: Release run)

- **Plan (canonical):** docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/a-board-restart-frees-a-plan-release` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`, Auto-review on)

This slice follows `bug/a-stopped-release-finish-leaves-a-record` (#3863) in heading order and waits until it merges. `docs/the-release-skills-name-what-the-code-says` follows this slice. The slices touch different files: finish-record work lives in `passkey.ts` and `release-finish.ts`, this slice in `release.ts`.

### What to build

A board that restarts during `POST /api/release` leaves a plan blocked. `releaseStatus` (`packages/board/src/server/release.ts`) reads a log with no state file as `running`. Only the board's `onExit` writes the state file, and the script runs detached, so a dead board never writes it. `handleRelease` then answers 409 `already-running` for that slug on every later POST. Only deleting `plot-release-<slug>.log` by hand clears it (#2873).

Fix it the way `interrogate.ts` already does:

- In `handleRelease`, after `fs.rmSync(statePath)` and before the 202, create the log and call `markBoardRun(statePath, log)` from `packages/fleet/src/shared/board-run.ts`. The state file then holds `running <pid> <startedAt>`.
- In `releaseStatus`, read the run through `readRunState(statePath, log)`. When the state is `failed` and `recorded === STOPPED_RECORD`, answer `failed` with a message that the release command stopped without recording an exit code, naming the log. Use the same shape as `interrogateStatus`. For any other failed record, keep the current message path (log tail, else `the release command exited <code>`).
- In `onExit` and `onError`, record the end through `writeState` from `board-run.ts` rather than `fs.writeFileSync`. `writeState` also releases the board's hold on the run. Keep the signal text (`signal SIGTERM`) behaviour: a non-numeric record still reads `failed`.
- The `already-running` guard keeps its place above the truncation and still keys on `state === 'running'`. A dead board's marker now reads `failed`, so the guard lets the next POST start.

Read `interrogate.ts:285-320` and `:555-580` first. It is the working pattern, and the plan names it as the model.

### Decisions the plan settles — do not re-derive them

- **Reuse `markBoardRun` and `readRunState`; write no new liveness check.** `readRunState` already compares the marker's pid and start time against the process table and turns a dead board into `STOPPED_RECORD`. A second implementation of pid checking drifts from it.
- **A run's log with no state file no longer means `running`.** The marker is written before the 202, so a log with no state file means the run was never marked. Do not keep the old fallback beside `readRunState`.
- **Do not touch the finish record.** `startFinish`, `finishReleaseOfPr` and the record store belong to slice 1. This slice edits no file under `release-finish.ts` or `passkey.ts`.
- **Absent is not false.** `readRunState` answers `unknown` for no log and no state file. `GET /api/release/<slug>` keeps answering `unknown` there, never `failed`.
- **Read the exit code, not the emptiness.** Tests assert the state word and message, not that a file exists.

### Done when

The plan's tests are the specification: board tests that fail before the fix.

- A log with a dead board's `running` marker reads `failed`, and a POST for that slug answers 202. Write the marker with a pid that is not alive and a start time that does not match. This catches an implementation that checks only whether the state file exists.
- A live run still answers 409 `already-running` and leaves its log untouched.
- Two different slugs run at once.
- The version loop in `packages/board/test/release.test.mjs` (`accepts a version with or without the v prefix`) fails with a message when the job never settles. Today `until(..., 5000)` returns `null` after 5 s and the assertions run on a silent timeout. Replace the silent timeout with an assertion that names the slug and the last state read.
- Rewrite the per-slug test as the plan says (#2873): no 5 s silent timeout, and a readable failure where the job never settles.

Also: no changeset names a skill bump for this slice unless a skill file changes. A board source change takes a `@plot-pm/board` patch changeset with the description first and the `bumps:` block last. Run `./scripts/check-changeset-packages.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite. Do not run `test:e2e` locally. Commit no generated board bundle (`scripts/check-no-bundle-diff.sh`). This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay for. A new function you write is an arrow.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create`. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/release.ts` and `packages/board/test/release.test.mjs`. It may add a unit test under `packages/board/test/unit/`. It may call `board-run.ts` and may not change it.

Other slices in flight: #3863 (`bug/a-stopped-release-finish-leaves-a-record`) holds `passkey.ts`, `release-finish.ts`, the record store and `release-unbooked.ts`. `docs/the-release-skills-name-what-the-code-says` holds `skills/plot-release/SKILL.md`, `skills/plot-deliver/SKILL.md` and `plot-issue-status.sh`. Dispatch verified neither collides with the files above.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
