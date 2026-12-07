# A killed booking frees its branch

> A booking whose earlier run was killed before its `finally` removes the leftover worktree that still holds the booking branch, where the pid in that worktree's path names no live process, and books as normal.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2741
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-killed-booking-frees-its-branch`

## Changelog

- A brief booking or a PR record that was killed (SIGKILL, or a board stop) no longer blocks every later booking for the same slug with "could not prepare a booking worktree". The next booking removes the leftover worktree when the process named in its path is gone, and proceeds. A leftover worktree whose process still runs is kept, and the booking refuses as before.

<!-- Board impact: none on rendering. The board's implement and record actions stop failing after a killed booking. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07.

- **The pid is in the path, not in the branch.** `brief-book.ts:179-180` names the branch `plot/brief-book-<slug>` and the worktree `.plot-brief-book-<slug>.<pid>`. `record-pr.ts:169-170` does the same with `plot/record-pr-<slug>`.
- **`addBranch` cannot take a branch another worktree holds.** `trees-git.ts:571-581` runs `git worktree add -q --no-track -B <branch> <path> <start>` and repeats only on a race. A leftover worktree that has the branch checked out makes git refuse, and the booking throws `could not prepare a booking worktree` (`brief-book.ts:185`, `record-pr.ts:175`) on every later run until a person removes the worktree.
- **Seven other bookings share the shape.** `approve.ts:1523`, `deliver.ts:995`, `release-finish.ts:342`, `verify.ts:728`, `story-status-move.ts:190` and `supersession.ts:404` each name a fixed `plot/<verb>-<slug>` branch and a pid-suffixed worktree, and all of them cut through `cutBooking` (`ladder.ts:267`).

## Design

### Approach

- **`[decision-stale-is-a-dead-pid]` A rule decides which leftover worktree is stale.** `staleBookingTree` (`packages/domain/src/rules/stale-booking.ts`, arrow function, TSDoc) takes the booking branch, the worktree list (path and branch per entry) and an `alive(pid)` answer per pid, and answers the path to remove or `null`. A worktree is stale where it holds `refs/heads/<booking branch>`, its basename ends in `.<pid>` with a decimal pid, and that pid reads not alive. A pid that reads alive, a liveness answer that failed, and a basename with no pid suffix answer `null`: an unknown keeps the tree.
- **One step runs it before every booking cut.** `clearStaleBooking(ctx, bookbr)` in `packages/board/src/server/entry/ladder.ts` reads `Trees.list()`, asks `Processes.isAlive` for each candidate pid, and calls `Trees.removeWithBranch(path, bookbr)` for the path the rule names. `cutBooking` runs it in `'add'` mode before it cuts, and the two direct `addBranch` calls for a named target (`brief-book.ts:184`, `record-pr.ts:174`) run it first. `LadderContext` gains an optional `processes`, `processesSystem` where absent.
- **A live sibling still refuses.** Two bookings for one slug at once keep today's behaviour: the second sees a live pid, removes nothing, and refuses.
- **The step logs what it removed.** One line, `removed a leftover booking worktree <path> (pid <n> is gone)`, goes to the booking's printer.

### Open Questions

None.

## Slices

### Stale booking

- `bug/a-killed-booking-frees-its-branch` — `clearStaleBooking` removes a leftover worktree holding the booking branch whose path names a dead pid, before every booking cut <!-- builds: staleBookingTree, a rule naming a dead booking's leftover worktree --> <!-- tests: tests that fail before the fix. test/reconcile/brief-book-entry.test.mjs: with a worktree .plot-brief-book-<slug>.<pid of an exited process> holding plot/brief-book-<slug>, a booking exits 0, pushes the brief, and the leftover path is gone. test/reconcile/record-pr.test.mjs: the same for plot/record-pr-<slug>, with and without --branch. Guards: a leftover whose pid is this test's own process keeps the tree and the booking exits 1. packages/domain/test/stale-booking.test.ts: dead pid names the path; live pid, failed liveness, no pid suffix and another branch answer null -->

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. One slice. The fix sits in the shared ladder, so it covers the brief booking and the PR record that the issue names and the seven other bookings that cut through `cutBooking`.

**Docs to update:** the `board/plot-brief-book.mjs` and `board/plot-record-pr.mjs` rows in `skills/plot/scripts/README.md` gain one sentence on the leftover worktree.

**Scope:** #2741 holds one MEDIUM and five LOW findings on PR #2740. Only the MEDIUM is planned; the LOW findings stay on the issue.
