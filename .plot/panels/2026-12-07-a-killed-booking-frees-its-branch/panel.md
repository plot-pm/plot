# Panel: a-killed-booking-frees-its-branch

Reconciled 2026-12-07. Mechanism: `unanimous amend` (correctness, operator, failure-cost). All three read the plan, issue #2741 and the cited code; correctness, operator and failure-cost each built a scratch repository and confirmed git refuses the booking branch while a leftover worktree holds it, even after the leftover directory is deleted. None ran the project's tests.

## What all three found

- **The match is too wide for a step that destroys work (all three).** The rule removes any worktree on the booking branch whose folder name ends in `.<digits>` where that number reads as a dead process. The removal is `git worktree remove --force` then `git branch -D` (`trees-git.ts:619-623`), with no pin, so uncommitted files and unpushed commits go. `needs-design.ts:471` books on the plan's own branch rather than a `plot/` branch, and a timestamp suffix reads as a dead pid, so a person's worktree can match (operator). Required: match only the caller's own path shape, `<desk root>/.plot-<verb>-<slug>.<pid>`, with a decimal pid of 1 or more (pid 0 reads as dead, `processes-shell.ts:124`, correctness), and never the main checkout.
- **The "removed" log line can be false (all three).** `removeWithBranch` always answers ok, so the line prints even when git refused. Required: re-read the worktree list and log only a confirmed removal. The refusal that remains when the old process is alive names the new path instead of the blocking leftover; it must name the leftover's path and pid and the next step.
- **The coverage claim is wrong in both directions (operator, failure-cost, correctness).** The plan says seven other bookings and lists six. `release-finish.ts:343` names its tree `.plot-release-finish-<pid>` with a dash and no slug, so the rule never matches it (correctness). `state-cut.ts:133` and `needs-design.ts:471` reach the step but are not named; `deliver.ts:524` with `--branch` cuts through `trees.add` and is not fixed at all. Only two entry points have tests.

## Where they add to each other

- correctness: the failure direction is safe in the cases asked: a reused pid reads alive and keeps the tree; a failed liveness read keeps it; a tree held by the caller's own pid (bookings in the board share one pid) is kept; two racing bookings stay safe because git refuses `branch -D` on a branch another worktree holds. The plan's `processesSystem` adapter does not exist; it is `processesShell` (`processes-shell.ts:119`).
- failure-cost: a failed `Trees.list()` must remove nothing; a booking in another pid namespace (a container sharing the checkout) reads as dead and should be named as out of scope. Cost per booking is one worktree-list read and at most one liveness signal.
- operator: say in the plan that the dead booking's unpushed commit is discarded and a re-run recreates it.

## A shared blind spot

All three asked whether the rule picks the right worktree; none asked whether a pin before the delete (`refs/plot/reaped/<branch>/<sha>`, as `loose-delete` and the reap do) would make a wrong match recoverable. With a pin, the narrow path match and the pin together make the step both precise and undoable; the plan should decide whether to pin.

## Required amendments

1. Match only `<desk root>/.plot-<verb>-<slug>.<pid>` with a decimal pid ≥ 1; never the main checkout; a failed `Trees.list()` removes nothing.
2. Log a removal only after re-reading the worktree list; name the leftover path, its pid and the next step in the remaining refusal.
3. Correct the coverage: name `state-cut.ts:133` and `needs-design.ts:471`, fix or exclude `release-finish.ts:343`'s path shape, and fix or name `deliver.ts:524` with `--branch`; add tests beyond the two entry points.
4. Decide whether to pin the tip before the delete, and say that an unpushed booking commit is discarded.
5. Fix `processesSystem` to `processesShell`, and name a foreign pid namespace as out of scope.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
