# An in-session plan approves on its branch

> `plot-approve` books an in-session plan with `Impl: same branch` on the branch that holds it, and no longer refuses because the default branch does not hold the plan.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2528
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3824 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/an-in-session-plan-approves-on-its-branch`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- `plot-approve` and `POST /api/approve` record the approval of an in-session plan with `Impl: same branch` on its work branch, in the caller's checkout. Before, the booking cut a worktree from the default branch, where the plan does not exist yet, and refused.

<!-- Board impact: none. The plan format, the template and the docs/plans layout do not change; the board's approve endpoint runs the same entry. -->

## Motivation

Issue #2528: `plot-approve.sh --who <handle> <slug>` refuses an in-session plan whose `Impl:` is `same branch` while the plan exists only on its work branch. The refusal reads `<plan> is not present in <repo>/.worktrees/.plot-approve-<slug>.<pid>`. `--dry-run` passes, so the refusal appears only on the real run. `/plot-approve` documents the opposite: for `Impl: same branch`, the records go on the work branch.

Verified on `origin/main` on 2026-12-01, in `packages/board/src/server/entry/approve.ts`:

- `:935-936` sets `sameBranch = !inSession && impl === 'same-branch'`, so `sameBranch` is false for every in-session plan.
- `:1308-1309` books on the caller's checkout only when `sameBranch` holds; otherwise `:1325-1326` calls `bookApproval`, which cuts the booking worktree from `origin/<main>` (`:1440`).
- `applyLocalWrites` (`:567-571`) then refuses with `<rel> is not present in <root>`.

## Design

### Approach

- **Two readings, kept apart.** `inSession` stays the review channel: it skips the PR read and the merge, and writes the in-session approvals row. A new reading, the booking home, decides where the record goes: the caller's checkout when `impl === 'same-branch'` and the checkout holds the plan, whatever the channel.
- **The booking follows the home.** For an in-session same-branch plan, the entry calls `applyLocalWrites` on `ctx.repoRoot`, stages and commits there as the `sameBranch` arm does today (`:1308-1324`), and pushes nothing. The tracker link is the plan file, because no plan PR exists.
- **A plan read from `origin/<main>` keeps its home.** The arm at `:944-953` reads an in-session plan that the default branch holds; that plan books on the default branch as today.
- **`--dry-run` says the same thing.** The dry-run prints the booking home, so a run that would book on the work branch says so, and a run that would refuse refuses in the dry-run too.

### Open Questions

- [ ] `[question-home-name]` Rename `sameBranch` to separate the channel from the home, or add a second variable? Recommended: add `bookHere` next to `sameBranch` and leave `sameBranch`'s other uses (merge skip, channel word) unchanged, so the diff touches only the booking arm.
- [ ] `[question-channel-word]` Which channel word goes on the `Approved:` record? Recommended: `in-session`, as for every other in-session approval (`:1274-1280`); the home changes where the record is written, not what it says.
- [ ] `[question-plan-absent]` What happens when the checkout does not hold the plan and the default branch does not either? Recommended: refuse before any write, in the dry-run as well, naming the branch to check out.

## Slices

### Booking

- `bug/an-in-session-plan-approves-on-its-branch` — the approve entry books an in-session plan with `Impl: same branch` in the caller's checkout on its work branch <!-- builds: a booking-home reading in approve.ts, separate from the review channel --> <!-- tests: an approve-entry test where an in-session same-branch plan exists only on its work branch: the run exits 0, the plan reads Approved with an in-session record in a commit on that branch, origin/main is untouched, and no booking worktree is created; the dry-run names the work branch as the booking home; an in-session plan read from origin/main still books on the default branch --> → #3827

## Notes

Created on 2026-12-01 from the issue sweep of 2026-12-01, for the sprint plot-builds-axsy.
