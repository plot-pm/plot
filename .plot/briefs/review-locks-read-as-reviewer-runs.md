## Implementation brief — the-board-shows-a-review-while-it-runs (slice: Review lock reading)

- **Plan (canonical):** `docs/plans/2026-12-08-the-board-shows-a-review-while-it-runs.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Branch:** `bug/review-locks-read-as-reviewer-runs` (base: `main`)
- **Ends as:** one PR to `main` (issue #4023)
- **Review of the code:** per repo convention (`Review: pr`, auto-review on)

Slice 1, `bug/the-board-shows-a-review-while-it-runs` (#4028), is merged (`d66378a17`). It added `liveReviewOf`, the optional `head` on a reviewer `RoleRun`, and the mapper call. This slice is independent of it and adds only the reading that feeds it more runs.

### What to build

A review that fleetd did not start, such as a person's `plot-review <pr>`, writes no entry in `.plot/state/review-in-flight.json`. The board reads only that file (`readReviewRuns`, called in `readRoleRuns`, `packages/board/src/server/fleet.ts:8894`), so such a run has no reviewer row and no `review running` word. Measured 2026-12-08 over the 200 newest reviews in this clone, a review takes a median of 116 s and a maximum of 281 s, so the gap is visible.

`plot-review` already holds an exclusive run lock for the whole run: `<common git dir>/plot/state/reviews/<pr>-<sha>.lock`, one line `<pid>\t<run id>` (`packages/board/src/server/entry/review.ts:454-471`, removed at the end). fleetd reads it through `reviewLockPath` and `reviewLockPid` (`packages/fleet/src/shared/auto-review.ts:196`, `:207`). Make the board server read the same files and hand each live lock to `roleRuns` as a `ReviewRead`.

- **Adapter, beside `readReviewRuns`:** list `reviews/*.lock`, parse the file name `<pr>-<sha>`, decode the body with the existing `reviewLockPid` format, probe the pid with the board's `pidAnswers`, and take the file's mtime as `startedAt`. Return `ReviewRead[]` (`{ entry, pidAlive }`, `entry.mode: 'review'`). No controller spawns; this is a read.
- **Wire it in `readRoleRuns`:** pass the in-flight reads and the lock reads as one `reviews` list.
- **Merge in the domain, in `roleRuns` (`packages/domain/src/rules/agent-roles.ts:95`):** a lock and an in-flight entry on the same PR and head give one run, with the earlier `startedAt`. A lock with no in-flight entry gives a run with its PR, head and start. A lock whose pid does not answer gives none.
- Update the TSDoc of `roleRuns` and `RoleRunSchema` (`packages/board/src/contract/schema.ts`) to name the lock as a second source.

### Settled decisions — do not re-derive

- **One run per head.** The run `id` is already `agent:reviewer:<pr>:<head7>`. Dedupe on PR plus a head prefix match, because a lock name carries the full sha and an in-flight entry can carry a shorter one. Without the merge, a fleetd-started run shows twice.
- **Liveness is the pid, not the file.** `reviewRunLive` takes an age bound and a grace. A lock whose pid is dead is a crashed run, so it yields none. Apply `reviewRunLive` to the lock read too, with the lock's mtime as `startedAt` and the same `reviewBoundMs`, so a stale lock with a recycled pid does not show forever. Keep the bound inside the domain rule; the adapter only reads facts.
- **Absent is not false.** A missing `reviews/` directory, an unreadable lock and a body that `reviewLockPid` rejects each give no run for that file and no error. They never make the whole reading `null`, and one bad lock must not hide the others. Do not read an empty result as "no review runs"; the view word rule already refuses to turn a finished verdict back into `review running`.
- **View only.** Do not touch `slicePrNext`, the review arm, the merge arm or `reviewPr`'s re-ask. "A Decision Reads The Index" governs decisions, and these keep reading the index and the host. This slice writes no state file and takes no lock.
- **Do not add a second lock-format parser.** Reuse `reviewLockPid`. If importing it from `packages/fleet` into the board server crosses a package boundary the repo does not allow, move the pure function into the domain and re-export it from fleet rather than copying it. Report which you chose in the PR.
- **Layering.** The domain owns the merge rule and takes readings as values; the adapter reaches the file system. Put the lock reader beside `readReviewRuns` in `packages/domain/src/adapters/review-start/review-start-node.ts` unless the board package already has a closer home; the `One place reaches a process` spawn ratchet counts `spawn`/`execFile` and this reader adds none.
- **Arrow functions** for every function you write, including tests (CLAUDE.md, "The Domain Package"). Do not convert neighbours. TSDoc states what the export does, its parameters, its return and its failure, and carries no history.
- **Open question `[question-release-review]`:** the release review holds the same lock and shows as a plain reviewer run. Do not name it as a release review here. State in the PR that it shows like any other run.

### Done when

The plan's slice `tests:` list is the specification:

- `packages/domain/test/agent-roles.test.ts`: a live lock read with no in-flight entry yields one reviewer run with the lock's PR, head and start (fails before the fix: no run, the reading has no lock input); a lock and an in-flight entry on the same PR and head yield one run with the earlier start; a lock whose pid does not answer yields none.
- `packages/board/test/unit/role-runs-read.test.ts`: a lock file `<pr>-<sha>.lock` holding a live pid (`process.pid`) under a temporary common dir appears in `readRoleRuns` as a reviewer run for that PR (fails before the fix: absent). The existing tests there use `root` as the repo root with no `.git`, so `commonGitDir` falls back to `<root>/.git`; write the lock under `<root>/.git/plot/state/reviews/`.

Add these because a naive implementation passes without them:

- A lock and an in-flight entry whose heads differ in length (7 against 40 characters, same prefix) yield one run. This catches an equality check that shows the run twice.
- A lock for PR A and an in-flight entry for PR B yield two runs. This catches a merge keyed on the head alone.
- A lock with a malformed body, and a lock named without a `<pr>-<sha>` shape, yield no run and leave a second, good lock in the same directory readable. This catches a reader that throws or returns `null` for the whole directory.
- A missing `reviews/` directory yields the in-flight runs unchanged. This catches a reader that turns absence into an empty or failed reading.
- A lock older than the review bound plus the grace yields none even where its pid answers. This catches a liveness check that trusts the pid alone.

Plus the repo gates. Add a changeset: first line the description, then the `bumps:` block last, as in `.changeset/a-review-of-an-empty-change-writes-failure.md`, with `plan: docs/plans/2026-12-08-the-board-shows-a-review-while-it-runs.md` and a `plot` patch bump. Do not edit versions by hand. Do not commit a rebuilt `board-server.mjs` or any bundle: `scripts/check-no-bundle-diff.sh` refuses it. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Keep it that way.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/agent-roles.ts` (the merge in `roleRuns`) and its TSDoc
- `packages/domain/src/adapters/review-start/review-start-node.ts` (the lock reader), or the board's equivalent home
- `readRoleRuns` in `packages/board/src/server/fleet.ts`, and `RoleRunSchema` TSDoc in `packages/board/src/contract/schema.ts`
- `packages/domain/test/agent-roles.test.ts`, `packages/board/test/unit/role-runs-read.test.ts`, and a reader test beside `packages/domain/test/review-start-node.test.ts`
- one changeset file

Other branches in flight: the sibling plans `a-held-pr-blocks-delivery-in-every-phase` and `the-sprint-filter-groups-by-tier` (approved the same day) edit Delivery tab code, not `roleRuns` or the review readers. Run `git fetch` and check the open PRs for `agent-roles.ts` and `fleet.ts` before you start, and report a collision rather than resolving it outside scope.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
