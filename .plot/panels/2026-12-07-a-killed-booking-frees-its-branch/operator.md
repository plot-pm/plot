# Operator juror

Position: amend

Read against `41f5a90c2` (this worktree's HEAD); the plan cites `4058e7148`. Cited lines in `brief-book.ts` and `record-pr.ts` match exactly; the other bookings have drifted by two lines (`approve.ts:1525`, `deliver.ts:997`, `release-finish.ts:344`, `verify.ts:730`, `story-status-move.ts:192`, `supersession.ts:406`).

## 1. Stated cause against the code

The cause holds. `brief-book.ts:179-180` and `record-pr.ts:169-170` name a fixed `plot/<verb>-<slug>` branch and a `.<pid>`-suffixed worktree. `trees-git.ts:571-582` runs `git worktree add -q --no-track -B` and repeats only on `isWorktreeRace`. A scratch repo shows git answers `fatal: 'plot/x' is already used by worktree at …` (rc 128) while a leftover holds the branch, even when the leftover directory is gone and git marks it `prunable`. Every later booking then throws `could not prepare a booking worktree` (`brief-book.ts:185`, `record-pr.ts:175`). The fleet path an operator hits is real: `implement-run.ts:126` and `:691` kill a `/plot-implement` child at `IMPLEMENT_TIMEOUT_MS`, and that child runs `plot-brief-book.mjs`.

The motivation's count is wrong. It says "seven other bookings" and names six. Two more callers reach `cutBooking` in `'add'` mode and are not named: `state-cut.ts:133` (the dispatch `Started` booking, `plot-dispatch.sh:3035-3044`, `plot/start-<slug>` at `.plot-start-<slug>.$$`) and `needs-design.ts:471`. One booking path is not covered at all: `deliver.ts:524` with `--branch` uses `resetBranch` on a handed-over detached worktree, not `cutBooking`, so a leftover `plot/deliver-<slug>` still blocks it after this change.

## 2. Does the slice fix what it claims, and do its tests fail first

For `plot/brief-book-<slug>` and `plot/record-pr-<slug>` the slice fixes the block, and the named entry tests fail before the fix: today `addBranch` fails on a branch another worktree holds, so the booking exits 1, and after the fix it removes the leftover and exits 0. The guard (leftover named with the test's own pid keeps the tree and exits 1) is correct and cheap.

The rule as written is too wide, and `cutBooking` is not booking-only. `needs-design.ts:471` calls `cutBooking(ctx, tmpwt, detail.branch, main, 'add')` where `detail.branch` is the plan's own branch, not a `plot/` booking branch. The rule's test is "holds `refs/heads/<branch>` and the basename ends in `.<decimal>` that reads not alive". Any worktree holding that branch whose basename ends in a dot and digits (a desk named after a version, `….26`, or a suffix that is a timestamp rather than a pid, where `kill(0)` on a number above the pid range answers ESRCH and reads dead) would be force-removed and its branch deleted with `git branch -D`. The rule must match the booking's own path shape: `<desk root>/.plot-<verb>-<slug>.<pid>`, the same prefix the caller builds for `tmpwt`, with only the pid differing. The unit test list must add "a worktree holding the branch outside the desk root, or with a different prefix, answers null".

No test covers a caller other than the two entries. One test through a `cutBooking` caller such as `approve` or `story-status-move` is needed to prove the "covers every booking" claim in the Notes.

## 3. What it can destroy or hide

The step runs `removeWithBranch` (`trees-git.ts:619-623`): `git worktree remove --force` then `git branch -D`. Forced removal discards the dead booking's uncommitted edits, and `branch -D` drops an unpushed booking commit with no pin. That is recoverable only by re-running the booking, which re-derives the same write. The plan must state that, or pin the tip at `refs/plot/reaped/<branch>/<sha>` before the delete as `plot-reap.sh` and `loose-delete` do.

The live-sibling refusal is safe under contention. Two new bookings racing over one dead leftover cannot delete each other's branch, because git refuses `branch -D` on a branch another worktree has checked out. PID reuse on a busy machine makes a dead booking's pid read alive; that keeps the tree and refuses, which is the safe direction.

## 4. What the operator sees, and is any line false

The success log can be false. `removeWithBranch` "always answers rather than failing" (`ports/trees.ts:412-425`). A scratch repo with a locked leftover shows `git worktree remove --force` fails (`cannot remove a locked working tree`, rc 128) and `git branch -D` fails (`used by worktree`). With the plan's design the printer writes `removed a leftover booking worktree <path> (pid <n> is gone)`, and the next line is the refusal `could not prepare a booking worktree`. The step must confirm the removal, by re-reading `Trees.list()` or by using `removeOnly` and `deleteBranch`, which report a failure, and print a refusal naming the leftover when the removal did not take.

The refusal that remains is not explainable to an operator. In `brief-book.ts:185` and `record-pr.ts:175` it names the NEW `tmpwt`, not the leftover that blocks it, and gives no next step (`needs-design.ts:473` and `deliver.ts:526` at least say `git worktree list`). When a live pid keeps the tree, the refusal must name the leftover path, its pid, that the pid is alive, and the command to clear it once that process is not a booking (`git worktree remove --force <path> && git branch -D <branch>`). That is the case an operator sees after PID reuse.

The change is host-agnostic. It makes no `gh`, `bb` or Jenkins call, so a Bitbucket repository with Jenkins behaves the same as GitHub. The log goes to the booking's printer; for a fleet `/plot-implement` run that is the child's output, not the board. The plan's "Board impact: none on rendering" is accurate.

## 5. What must be added before the slice lands

1. Restrict `staleBookingTree` to the caller's own booking path prefix under the desk root, and test that a worktree with another prefix or outside the desk root answers null. Without this the step can delete a person's branch through `needs-design.ts:471`.
2. Print the removal line only after a confirmed removal, and refuse by name, naming the leftover, when removal fails (locked tree).
3. Change the remaining refusal in `brief-book.ts` and `record-pr.ts` to name the blocking worktree, its pid and the manual command.
4. Correct the motivation: name `state-cut.ts:133` and `needs-design.ts:471`, and either cover `deliver.ts:524` (`--branch`, `resetBranch`) or state that it is out of scope.
5. State that the dead booking's unpushed commit is discarded and recovered by re-running, or pin it before `branch -D`.
6. Add one test through a `cutBooking` caller other than the two entries.
