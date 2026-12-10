# Failure and cost juror

Position: amend

## 1. Stated cause against current main

The cause holds on `41f5a90c2`. `brief-book.ts:179-180` names `plot/brief-book-<slug>` and `.plot-brief-book-<slug>.<pid>` with `pid: process.pid` (`brief-book.ts:258`); `record-pr.ts:169-170` does the same (`record-pr.ts:246`). The only cleanup is the `finally` at `brief-book.ts:220` and `record-pr.ts:207`, which a SIGKILL skips.

`addBranch` (`trees-git.ts:571-582`) runs `git worktree add -q --no-track -B` and repeats only where `isWorktreeRace` matches. A scratch repository confirmed the refusal: with a leftover worktree on `plot/b`, `git worktree add -B plot/b` exits 128 with `'plot/b' is already used by worktree`, and it does so even after the leftover directory is deleted (the entry reads `prunable`).

The cited line numbers are 2 off on this main: `approve.ts:1525`, `deliver.ts:997`, `release-finish.ts:344`, `verify.ts:730`, `story-status-move.ts:192`, `supersession.ts:406`. The Motivation says "seven" and lists six.

The list misses three `cutBooking(..., 'add')` callers that the change also reaches: `needs-design.ts:471` (`plot/needs-design-<slug>`), `deliver.ts:524` and `state-cut.ts:133`. `state-cut.ts` is called by `plot-dispatch.sh:3044` with `tmpwt="$wt_root/.plot-start-$slug.$$"` (`plot-dispatch.sh:3036`), so its pid is the dispatching shell's pid, which also matches the rule's shape. The change is correct for all three, but the plan must name them so the reviewer knows the reach.

## 2. Slices and failing-first tests

The brief-book test (leftover with an exited pid, booking exits 0, path gone) fails before the fix (exit 1, `could not prepare a booking worktree`) and passes after. The record-pr test with and without `--branch` does the same for both of its cut routes (`record-pr.ts:174`).

The live-pid guard passes before and after. That is correct for a guard, but it is not a failing-first test.

Three routes have no test: brief-book with `--branch` (`brief-book.ts:184`, the direct `addBranch` the plan says it covers), `cutBooking` with a declared `State branch` (`ladder.ts:277-286`, where the cut follows two `fetchRef` calls), and every other caller of `cutBooking`. The shared code covers the last group, but one entry-level test for `approve` or `deliver` would prove the claim that the Changelog makes for seven bookings.

`deliver --branch` is not fixed. That route cuts with `trees.add` (detached, `deliver.ts:282`) and then `resetBranch(tmpwt, 'plot/deliver-<slug>', ...)` (`deliver.ts:524`). `resetBranch` refuses a branch that another worktree holds (`ports/trees.ts:378-379`), so a killed deliver still blocks every later `deliver --branch` for that slug. The plan must add `clearStaleBooking` before `bookingPlace` on that route, or state that the route is out of scope.

## 3. What the change can destroy

The removal is `git worktree remove --force` and then `git branch -D` (`trees-git.ts:619-623`). Both destroy work that cannot be recovered: uncommitted files in the leftover tree, and a commit on the booking branch that never reached the remote. No pin is written first, unlike `refs/plot/reaped/<branch>/<sha>` for the reaper.

For a booking leftover, this loss is acceptable. The content comes from the command's arguments and the plan file, and the next run writes it again. The plan should say so in one sentence, so that a later reader does not extend the rule to a tree whose content cannot be regenerated.

The match is wider than the booking shape. The rule as written matches any worktree that holds `refs/heads/<booking branch>` and whose basename ends in `.<decimal>`. A person who checks out `plot/approve-x` to inspect a failed booking in a tree named, for example, `debug.2`, loses that tree and its uncommitted changes. The rule must also require the basename `.plot-<verb>-<slug>.<pid>` that the caller derives from its own `tmpwt`, and the parent directory to be the desk root. The cleanest form passes the caller's own `tmpwt` and matches the leftover path on everything except the pid.

The liveness read fails in the safe direction. `signalZero` (`adapters/signal-zero.ts`) maps `ESRCH` to gone, `EPERM` to alive and every other error to `null`, and `isAlive` answers `failed` on `null` (`processes-shell.ts:123-127`). The plan keeps the tree on `failed`. A reused pid reads alive and keeps the tree, so the cost of a wrong answer is today's refusal, not a lost tree.

One unsafe case remains: a booking that runs in another pid namespace (a container or VM that shares the checkout) reads as gone from the host and loses a live tree. This is rare, and the plan does not need to fix it, but it should name it.

The plan does not say what happens when `Trees.list()` fails. The step must remove nothing and let the cut run and refuse as today. Add that sentence to the Approach section and one case to `stale-booking.test.ts` or the entry test.

## 4. What a person or the fleet sees

The planned log line can be false. `removeWithBranch` always answers success (`trees-git.ts:615-623`, "never `failed`"), so `removed a leftover booking worktree <path> (pid <n> is gone)` prints even where git refused the removal. The step must read the worktree list again, or use `removeOnly` and `deleteBranch`, which report failure (`trees-git.ts:625-629`), and print the line only where the tree is gone. Otherwise it must print a different line that says the removal failed.

The refusal in the live-pid case names the wrong path. `could not prepare a booking worktree at <tmpwt>` names the new path, which does not exist, not the leftover that blocks the cut. The rule already finds the leftover and its live pid. The refusal should name both, as `needs-design.ts:473` already tells the person to check `git worktree list`.

## 5. Cost

The step runs once per booking, and a booking runs once per operator or controller command, not once per fleet pass. Each run adds one `Trees.list()`, which reads the `worktrees/*` files and spawns `git worktree list` only where that read answers `unaskable` (`trees-git.ts:241-298`), and at most one `kill(pid, 0)` per candidate, which starts no process. In the normal case nothing matches and nothing is removed. The cost is negligible.

## 6. What the plan must add before its slices land

- Narrow `staleBookingTree` to the caller's own booking path shape (desk root, `.plot-<verb>-<slug>.` prefix, decimal pid), not to any basename that ends in `.<pid>`.
- State that a failed `Trees.list()` removes nothing, and test it.
- Print the removal line only after a confirmed removal; `removeWithBranch` cannot confirm one.
- Cover `deliver --branch` (`deliver.ts:282`, `:524`), or name it as out of scope.
- Correct the caller list: six cited sites at their current lines, plus `needs-design.ts:471`, `deliver.ts:524` and `state-cut.ts:133`.
- Add a brief-book `--branch` case to the entry test, and name the leftover tree and its live pid in the refusal.
- Add one sentence that the removal destroys the killed run's uncommitted and unpushed booking content, and that this is acceptable only because a re-run writes the same content again.
