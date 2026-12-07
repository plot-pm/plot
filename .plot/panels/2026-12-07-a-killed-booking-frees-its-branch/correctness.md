# Correctness juror

Position: amend

## 1. Stated cause against current main

The cause matches the code at `41f5a90c2`. `brief-book.ts:179-180` names `plot/brief-book-<slug>` and `.plot-brief-book-<slug>.<pid>`; `record-pr.ts:169-170` names `plot/record-pr-<slug>` and `.plot-record-pr-<slug>.<pid>`. The only cleanup is the `finally` at `brief-book.ts:217` and `record-pr.ts:206`, which a SIGKILL or an unhandled SIGTERM skips.

`trees-git.ts:571-581` runs `git worktree add -q --no-track -B <branch> <path> <start>` and repeats only where `isWorktreeRace` matches. A probe in a scratch repository confirms git refuses with `fatal: 'plot/x' is already used by worktree at ...` (exit 128), so the booking throws `could not prepare a booking worktree` (`brief-book.ts:185`, `record-pr.ts:175`) on every later run.

The line numbers for the other bookings are off by one (`approve.ts:1524-1525`, `deliver.ts:996-997`, `verify.ts:729-730`, `story-status-move.ts:189`, `supersession.ts:403`), which does not change the claim.

## 2. Each slice against its claim

The rule's core decision is correct for the cases the lens names. A dead pid names the path. A reused pid reads alive, so the tree is kept and the booking refuses as today: reuse can only fail safe, never remove a live tree. A failed liveness answer (`signalZero` returns null, `processes-shell.ts:123-127`) keeps the tree. A basename with no `.<digits>` suffix keeps the tree. A leftover whose pid equals the caller's own pid reads alive and is kept, which is correct: the board runs supersede and story-status in its own process (`POST /api/supersede`), so two in-process bookings for one slug share one pid and one path.

The claim that the fix covers every booking through `cutBooking` is false for one caller. `release-finish.ts:343` names the tree `.plot-release-finish-<pid>` with a dash and no slug, and its branch is `plot/release-<tag>` (`release-finish.ts:342`). A rule that requires a basename ending in `.<pid>` never matches it, so a killed release finish still blocks every later finish for that tag. The plan must either rename that path to `.plot-release-finish-<tag>.<pid>` or test the rule against it and drop it from the coverage claim.

The other `cutBooking` callers fit the rule: `deliver.ts:232`, `needs-design.ts:464` with `plot/needs-design-<slug>` (`workflows/needs-design.ts:203`), and `state-cut.ts:133`, whose path comes from `plot-dispatch.sh:3036` as `.plot-start-<slug>.$$`. For that caller the pid is the dispatch shell, which outlives the node process and keeps using the tree after `plot-state-cut.mjs` returns, so liveness of `$$` is the right question.

`LadderContext` defaults to `processesSystem` in the plan, and no such export exists. The adapter is `processesShell(context)` (`processes-shell.ts:119`). The slice must name the real constructor.

`Processes.isAlive` answers `false` for a pid that is not a positive integer (`processes-shell.ts:124`). A basename ending in `.0` therefore reads as a dead pid and its tree is removed. The rule must require a pid of 1 or more, and the domain test must cover `.0`.

The rule should exclude the main checkout (`Worktree.isMain`). A person who checks out a booking branch in a main checkout whose directory name ends in `.<digits>` would otherwise have that checkout passed to `git worktree remove --force`, which git refuses for the main tree, but the following `git branch -D` is not reached only because git also refuses to delete a checked-out branch. The guard belongs in the rule, not in git's refusals.

The plan says the rule matches `refs/heads/<booking branch>`; `worktreesOf` strips `refs/heads/` (`trees-git.ts:221`), so the rule must compare the short name.

The failing-first tests are sound. Both contract tests run the built bundle as a child process (`brief-book-entry.test.mjs:32-33`), so the guard "a leftover whose pid is this test's own process" uses a live pid that is not the booking's own pid, and the test fails today (exit 1) and passes after (exit 0). The pid of an exited child can be reused before the booking reads it; the risk is small and makes the test fail, not pass falsely.

## 3. What the change can destroy or hide

`removeWithBranch` runs `git worktree remove --force` and `git branch -D` (`trees-git.ts:619-623`). It discards uncommitted edits in the leftover and an unpushed booking commit on the branch. Both are disposable by construction: every booking re-applies its write from the plan and its arguments, and the ladder's own retry already resets the branch with `-f -B`. The loss is recovered by the re-run the plan enables.

A leftover whose directory was deleted (prunable) is handled: in a scratch repository `git worktree remove --force` on the missing path exited 0 and `git branch -D` then succeeded, and `worktree add -B` worked afterwards.

A race between two bookings for one slug is safe. If booking A removes the dead leftover and cuts its own tree before booking B's removal runs, B's `git worktree remove` targets a path that is gone and B's `git branch -D` is refused because A's tree has the branch checked out. If both cut at once, `addBranch`'s race retry lets one win and the other refuses as today.

The rule trusts the local process table. A booking run in another pid namespace that shares the worktree root (a container with the repository mounted) reads as dead and its live tree is removed. The plan should state that bookings are assumed to run in one pid namespace per clone.

## 4. What a person or the fleet sees

`removeWithBranch` always answers `ok` (`trees-git.ts:615-623`), so the planned line `removed a leftover booking worktree <path> (pid <n> is gone)` prints even where git refused the removal, and the booking then fails with `could not prepare a booking worktree at <its own tmpwt>`. That line is false in that case. The step must re-read `Trees.list()` after the removal and print the line only where no tree holds the branch, or refuse naming the leftover path.

Where a live pid holds the branch, the refusal still names the caller's own `tmpwt`, a path that does not exist, and not the tree that blocks it. The plan keeps that behaviour. A refusal that names the leftover path and its live pid costs one string and tells the person what to look at.

## 5. What the plan must add before the slice lands

Make `release-finish.ts:343` fit the rule or remove it from the coverage claim, with a test either way.

Name `processesShell` as the default for `LadderContext.processes`.

Require a pid of 1 or more and exclude `isMain` in `staleBookingTree`, with domain tests for `.0` and for a main checkout.

Confirm the removal by re-reading the worktree list before the log line, and name the leftover path and its pid in the refusal when a live pid holds the branch.

State the one-pid-namespace assumption in the rule's TSDoc.
