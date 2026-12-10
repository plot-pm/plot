## Implementation brief — a-killed-booking-frees-its-branch

- **Plan (canonical):** `docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/a-killed-booking-frees-its-branch` (base: `sprint/plot-proves-axsy-unattended` if the plan's sprint branch exists on origin, else `main`; the dispatch manifest names it)
- **Ends as:** one PR to the base
- **Review of the code:** PR review per repo convention (`Review: pr`)

One slice, no slice above or below it, no `waits:` line.

### What to build

A booking that was killed (SIGKILL, or a board stop) before its `finally` leaves a worktree `.plot-brief-book-<slug>.<pid>` that holds branch `plot/brief-book-<slug>`. Every later booking for that slug runs `git worktree add -q --no-track -B <branch> <path> <start>` (`trees-git.ts:571-581`), git refuses because another worktree holds the branch, and the booking throws `could not prepare a booking worktree` (`brief-book.ts:185`, `record-pr.ts:175`) until a person removes the worktree by hand. Issue #2741 (MEDIUM finding on PR #2740) is the observed failure. `record-pr.ts` has the same shape with `plot/record-pr-<slug>`.

Build two pieces and wire them:

1. **`staleBookingTree`** in `packages/domain/src/rules/stale-booking.ts`: an arrow function with TSDoc. Inputs: the booking branch, the worktree list (path and branch per entry), and an `alive(pid)` answer per pid. Output: the path to remove, or `null`. A worktree is stale where it holds the booking branch, its basename ends in `.<pid>` with a decimal pid, and that pid reads not alive.
2. **`clearStaleBooking(ctx, bookbr)`** in `packages/board/src/server/entry/ladder.ts`: reads `Trees.list()`, asks `Processes.isAlive` for each candidate pid, calls `Trees.removeWithBranch(path, bookbr)` on the path the rule names, and prints one line to the booking's printer: `removed a leftover booking worktree <path> (pid <n> is gone)`.

Wiring: `cutBooking` (`ladder.ts:267`) runs the step in `'add'` mode before it cuts. The two direct `addBranch` calls for a named target (`brief-book.ts:184`, `record-pr.ts:174`) run it first. `LadderContext` (`ladder.ts:37`) gains an optional `processes: Processes`, defaulting to the real adapter where absent. Seven other bookings (`approve.ts`, `deliver.ts`, `release-finish.ts`, `verify.ts`, `story-status-move.ts`, `supersession.ts`) cut through `cutBooking`, so they gain the fix with no edit of their own.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **Stale means a dead pid in the path, and nothing else.** The pid is in the worktree basename, not the branch (`brief-book.ts:179-180`, `record-pr.ts:169-170`). Age, an `occupied` worktree state and a lock file are not the rule. Do not add a second signal.
- **An unknown keeps the tree.** A pid that reads alive, a liveness answer with `ok: false`, and a basename with no decimal pid suffix all answer `null`. Removing a tree on a failed read is the destructive error; a refusal costs one retry. This is the repo's "absent is not false" rule.
- **A live sibling still refuses.** Two bookings for one slug at once keep today's behaviour: the second sees a live pid, removes nothing, and `addBranch` refuses. Do not queue or wait.
- **The rule goes in the domain, the removal in the ladder.** Layering rule: the rule is pure and takes readings as values; `clearStaleBooking` is the caller that reads. The rule imports nothing but `zod` and types.
- **Remove with `removeWithBranch`, not a new port method.** It exists (`ports/trees.ts:425`). Do not add a port operation.
- **One fix in the shared ladder, not seven.** Do not patch `brief-book.ts` and `record-pr.ts` separately beyond the two direct `addBranch` call sites.

Verify before relying on it: the plan says the worktree "holds `refs/heads/<booking branch>`", while `Worktree.branch` (`entities/worktree.ts:53`) is documented as "the branch checked out". Read `Trees.list()`'s adapter to learn whether it returns the short name or the full ref, and compare in that form. A test with a real `git worktree add` pins it.

The plan names `processesSystem` as the default adapter. No adapter of that name exists on `main`: the adapters are `processesShell`, `processesFiles` and `processesTable` (`packages/domain/src/adapters/index.ts:332-334`), and `reap.ts:12` imports `processesFiles`. Pick the one that answers `isAlive` for a bare pid, as `reap.ts` does, and say which in the PR.

### Done when

The plan's `## Done when` and the slice's `tests:` annotation are the specification. Tests that fail before the fix:

- `test/reconcile/brief-book-entry.test.mjs`: with a worktree `.plot-brief-book-<slug>.<pid of an exited process>` holding `plot/brief-book-<slug>`, a booking exits 0, pushes the brief, and the leftover path is gone. Use a pid you spawned and reaped, so the answer is not a guess.
- `test/reconcile/record-pr.test.mjs`: the same for `plot/record-pr-<slug>`, with and without `--branch`. The `--branch` case is the named-target path with its own `addBranch` call.
- Guard: a leftover whose pid is the test's own process keeps the tree and the booking exits 1. Without it, a rule that removes every leftover passes the first two tests.
- `packages/domain/test/stale-booking.test.ts`: dead pid names the path; live pid, failed liveness, no pid suffix and another branch each answer `null`. The failed-liveness case catches a rule that reads "not alive" as "dead".

Gates: add a changeset (`plot` package, description first, `bumps:` block last, `plan:` line inside the block; no skill bump needed unless a SKILL.md changes). Update the `board/plot-brief-book.mjs` and `board/plot-record-pr.mjs` rows in `skills/plot/scripts/README.md` with one sentence on the leftover worktree. Write new functions as arrows. Rebuild nothing into the PR: `scripts/check-no-bundle-diff.sh` refuses a generated bundle in the diff.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file and should add no shell. If it does, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/stale-booking.ts` (new), `packages/domain/test/stale-booking.test.ts` (new), `packages/board/src/server/entry/ladder.ts`, `brief-book.ts`, `record-pr.ts`, the two reconcile tests above, one changeset, and the README rows. Do not touch the other six bookings' files. Do not fix the five LOW findings on #2741; the plan leaves them on the issue. Other slices of `plot-proves-axsy-unattended` are in flight: check `git diff --stat origin/<base>` against `ladder.ts` before the first push, since it is a shared file.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
