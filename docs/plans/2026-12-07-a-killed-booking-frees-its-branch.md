# A killed booking frees its branch

> A booking whose earlier run was killed before its `finally` pins and removes the leftover worktree that still holds the booking branch, where that worktree's path is the booking's own path with a pid that names no live process, and books as normal.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2741
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-killed-booking-frees-its-branch`
- **Started:** 2026-12-07, Jan Wloka, `bug/a-killed-booking-frees-its-branch-v2`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- A booking that was killed (SIGKILL, or a board stop) no longer blocks every later booking for the same slug with "could not prepare a booking worktree". The next booking pins the leftover branch's tip at `refs/plot/reaped/<branch>/<sha>`, removes the leftover worktree when the process named in its path is gone, and proceeds. A leftover worktree whose process still runs is kept, and the refusal now names that worktree, its pid and the command that clears it.

<!-- Board impact: none on rendering. The board's implement and record actions stop failing after a killed booking. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07, and the line numbers below re-read at `41f5a90c2`.

- **The pid is in the path, not in the branch.** `brief-book.ts:179-180` names the branch `plot/brief-book-<slug>` and the worktree `.plot-brief-book-<slug>.<pid>`. `record-pr.ts:169-170` does the same with `plot/record-pr-<slug>`.
- **`addBranch` cannot take a branch another worktree holds.** `trees-git.ts:571-581` runs `git worktree add -q --no-track -B <branch> <path> <start>` and repeats only on a race. A leftover worktree that has the branch checked out makes git refuse, also after the leftover directory is deleted, and the booking throws `could not prepare a booking worktree` (`brief-book.ts:185`, `record-pr.ts:175`) on every later run until a person removes the worktree.
- **Ten booking cuts share the shape.** Through `cutBooking` (`ladder.ts:267`) in `'add'` mode: `approve.ts:1525`, `deliver.ts:997` (`plot/release-<slug>`), `deliver.ts:524` without `--branch`, `verify.ts:730`, `story-status-move.ts:192`, `supersession.ts:406`, `release-finish.ts:344`, `needs-design.ts:471` and `state-cut.ts:133`. Through a direct `addBranch` for a named target: `brief-book.ts:184` and `record-pr.ts:174`. Through `resetBranch` on a detached worktree: `deliver.ts:524` with `--branch`, whose `resetBranch` runs `git checkout -q -f -B` (`trees-git.ts:601-607`), which git refuses for a branch another worktree holds.
- **Two paths differ from the common shape.** `release-finish.ts:343` names its worktree `.plot-release-finish-<pid>`, with no tag. `state-cut.ts:133` takes its path from `plot-dispatch.sh:3036`, `.plot-start-<slug>.$$`, so its pid is the dispatching shell's pid, which keeps using the worktree after the node process returns. `needs-design.ts:471` cuts `plot/needs-design-<slug>` (`workflows/needs-design.ts:203`): its plan PR target returns at `needs-design.ts:466` and its caller-checkout target at `:447`, before the cut, so the cut never takes the plan's own branch.

## Design

### Approach

- **`[decision-stale-is-a-dead-pid]` A rule decides which leftover worktree is stale.** `staleBookingTree` (`packages/domain/src/rules/stale-booking.ts`, arrow function, TSDoc) takes the caller's own booking path, the booking branch, the worktree list (path, branch, `isMain` per entry) and an `alive(pid)` answer per pid, and answers the path to remove or `null`. The prefix is the caller's own path less its final `.<decimal>` segment. A worktree is stale only where all of these hold: it is not the main checkout; its branch equals the booking branch, compared as the short name that `worktreesOf` strips to (`trees-git.ts:221`); its path is the prefix, then `.`, then a decimal pid of 1 or more with no leading zero; and that pid reads not alive. A worktree outside the desk root, with another prefix, or with pid 0 answers `null`: `isAlive` answers `false` for a pid that is not a positive integer (`processes-shell.ts:124`), so the rule refuses `.0` itself. A pid that reads alive, a liveness answer that failed and a path with no pid suffix answer `null`: an unknown keeps the tree.
- **The rule assumes one pid namespace per clone.** A booking that runs in another pid namespace and shares the desk root (a container with the repository mounted) reads as dead from the host. That case is out of scope, and the rule's TSDoc names the assumption.
- **One step runs it before every booking cut.** `clearStaleBooking(ctx, tmpwt, bookbr)` in `packages/board/src/server/entry/ladder.ts` reads `Trees.list()`, asks `Processes.isAlive` for each candidate pid, and acts on the path the rule names. A failed `Trees.list()` removes nothing, and the cut then runs and refuses as today. `cutBooking` runs the step in `'add'` mode before it cuts. The direct `addBranch` calls (`brief-book.ts:184`, `record-pr.ts:174`) and the `--branch` route of deliver, before its `resetBranch` (`deliver.ts:524`), run it first. `LadderContext` (`ladder.ts:37`) gains optional `processes`, `refs` and `pinnedTips`, defaulting to `processesShell` (`processes-shell.ts:119`), `refsGit` (`refs-git.ts:550`) and `pinnedTipsFile` (`pinned-tips-file.ts:68`).
- **`[decision-pin-before-delete]` The step pins the tip before it deletes the branch.** It resolves `refs/heads/<bookbr>` and pins it through `PinnedTips.pin` at `refs/plot/reaped/<bookbr>/<sha>` with a row in `.plot/state/reaped.tsv`, as `reap.ts:380-386` and `loose-delete-command.ts:116` do. A tip that does not resolve, or a pin that does not land, removes nothing (the port's "no pin, no delete", `ports/pinned-tips.ts:13-15`), and the cut refuses as today. After the pin the step calls `Trees.removeOnly(path)` and `Trees.deleteBranch(bookbr)`, which report a failure (`trees-git.ts:625-629`), in place of `removeWithBranch`, which always answers ok (`trees-git.ts:615-623`). The reap's 30-day prune (`reap.ts:330`) removes the pin.
- **The removal discards the dead booking's own content, and a re-run writes it again.** The leftover's uncommitted files go with `git worktree remove --force`. Its unpushed booking commit leaves the branch and stays reachable through the pin. Every booking re-derives its write from the plan file and its arguments, so the re-run that this change enables writes the same content. The rule must not extend to a worktree whose content cannot be regenerated.
- **The step logs only a confirmed removal.** After the removal the step reads `Trees.list()` again. Where no worktree holds the booking branch, it prints `removed a leftover booking worktree <path> (pid <n> is gone); its tip is pinned at refs/plot/reaped/<bookbr>/<sha>`. Where a worktree still holds it, or the re-read fails, it prints no removal line, and the booking refuses as below.
- **A live or unremovable leftover refuses by name.** Where a live pid holds the branch, or the removal did not take (a locked worktree), the refusal names the leftover path, its pid, whether that pid is alive, and the command that clears it once that process is no booking: `git worktree remove --force <path> && git branch -D <bookbr>`. This replaces `could not prepare a booking worktree at <tmpwt>` in `brief-book.ts:185` and `record-pr.ts:175`, which names the new path and not the one that blocks it. Two bookings for one slug at once keep today's behaviour: the second sees a live pid, removes nothing, and refuses. A race over one dead leftover stays safe, because git refuses `branch -D` on a branch another worktree holds.
- **`release-finish` takes the common path shape.** `release-finish.ts:343` names its worktree `.plot-release-finish-<tag>.<pid>`, so the step derives the prefix as it does for every other caller.
- **Cost.** One `Trees.list()` per booking, and at most one `kill(pid, 0)` per candidate, which starts no process. A booking runs once per operator or controller command.

### Open Questions

None.

## Slices

### Stale booking

- `bug/a-killed-booking-frees-its-branch-v2` — `clearStaleBooking` pins and removes a leftover worktree at the booking's own path with a dead pid that holds the booking branch, before every booking cut, and names a leftover it keeps <!-- builds: staleBookingTree, a rule naming a dead booking's leftover worktree --> <!-- tests: tests that fail before the fix. test/reconcile/brief-book-entry.test.mjs: with a worktree .plot-brief-book-<slug>.<pid of an exited process> holding plot/brief-book-<slug>, a booking exits 0, pushes the brief, leaves refs/plot/reaped/plot/brief-book-<slug>/<sha> and a reaped.tsv row, and the leftover path is gone; the same with --branch. test/reconcile/record-pr.test.mjs: the same for plot/record-pr-<slug>, with and without --branch. One entry test through another cutBooking caller (approve or story-status-move) and one through deliver --branch. Guards: a leftover whose pid is this test's own process keeps the tree, the booking exits 1, and the refusal names the leftover path and pid; a locked leftover keeps the tree, prints no removal line and refuses by name; a failed pin removes nothing. packages/domain/test/stale-booking.test.ts: dead pid at the caller's prefix names the path; live pid, failed liveness, no pid suffix, pid 0, a leading-zero pid, another branch, another prefix, a path outside the desk root, the main checkout and the release-finish shape with a tag containing dots answer as the rule states --> → #3993

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

Amended on 2026-12-07 from the panel in `.plot/panels/2026-12-07-a-killed-booking-frees-its-branch/`. The slice was reworked after the panel of 2026-12-07: the first push of `bug/a-killed-booking-frees-its-branch` (PR #3974) predates these amendments.

On 2026-12-07 the slice moved to branch `bug/a-killed-booking-frees-its-branch-v2`: its first PR #3974 predated the panel's amendments and was closed unmerged, and no controller re-dispatches a slice whose PR reached review (#3978). The first branch's tip is pinned at `refs/plot/reaped/bug/a-killed-booking-frees-its-branch/<sha>` on the operator's clone.

**Proposed MoSCoW tier:** Should. One slice. The fix sits in the shared ladder, so it covers the brief booking and the PR record that the issue names and every other booking cut listed under Motivation.

**Docs to update:** the `board/plot-brief-book.mjs` and `board/plot-record-pr.mjs` rows in `skills/plot/scripts/README.md` gain one sentence on the leftover worktree and its pin.

**Scope:** #2741 holds one MEDIUM and five LOW findings on PR #2740. Only the MEDIUM is planned; the LOW findings stay on the issue. A booking in another pid namespace is out of scope.
