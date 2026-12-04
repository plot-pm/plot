## Implementation brief — a-conflicting-pr-with-no-holder-gets-the-fixer (slice: Fixer owner)

- **Plan (canonical):** docs/plans/2026-12-04-a-conflicting-pr-with-no-holder-gets-the-fixer.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-fresh-claim-with-no-holder-gets-the-fixer` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This slice is first in heading order. `bug/the-conflict-action-names-the-fixer` (board wording, `skippedClaimedBranches`) waits on it and has no remote ref yet. Touch nothing of that slice.

### What to build

**The failure (#3642).** A PR whose head branch carries a claim marker younger than `Claim stale after` (24 h), with no worktree on this machine and no registry manifest, reads as a live desk. `fleetOwner` (`packages/domain/src/rules/fleet-scope.ts:54-62`) answers `desk` at `:62`, so `fleetScope` skips the person-quiet hour and the arms read `readings.desk`. In `auto-fixer.ts` that is `{ dead: false, why: 'elsewhere' }` and `conflictArm` answers `none('desk-alive')`. Measured 2026-11-21 on #3618 and #3626: a conflicting PR waited up to 24 h on a desk that did not exist, and an empty worktree on this machine made the same branch read dead and the fixer start.

**The change.** In `fleetOwner`, a claimed branch with `worktree === 'absent'` and `manifest === false` answers `none` whatever the marker's age. A branch with a worktree here and a marker keeps `desk` (`:60`). Manifest keeps `desk` (`:58`). `unread` handling is unchanged. The person-quiet hour (`PERSON_QUIET_MS`, `fleetScope`) is untouched and is what protects an agent on another machine: a working agent pushes inside that hour, so its head stays held.

**Why `fleetOwner` alone is enough.** `fixerPrNext` (`slice-pr-next.ts:670`) reads `scope.owner === 'none'` as `desk: { dead: true }`, which overrides the `elsewhere` reading `auto-fixer.ts` computes. Do not change `deskGone`, `conflictArm`, `ciRedArm` or the `desk` reading in `auto-fixer.ts`. The same owner feeds the review arm through `readReviewOwners` (`auto-review.ts:264`), so a fresh deskless claim now also becomes reviewable once the hour passes. That is intended; name it in the PR body.

### The decisions the plan settles — do not re-derive them

**No machine name in the claim marker, so no cross-machine test is possible.** The claim commit is `plot: claim <branch>` and carries no host. The open question `[question-other-machine]` is answered *accept*: an agent on another machine that has gone quiet for over an hour loses the hold. A person with two fleets on one repository keeps a worktree on both machines or raises `PERSON_QUIET_MS`. Do not add a machine field to the marker.

**Restarting a conflicting open PR is out of scope.** `[question-restart-on-open-pr]` is answered *no*: `restartWorker` refuses `reached-review` for an open PR (`dispatch-verbs.ts:234-238`) and stays that way. The fixer merges `origin/<base>` in under its budget, never rebases, never force-pushes (`fixer-start.ts:84-98`).

**Dead input.** After the change, `claimStaleMs` in `FleetOwnerInput` is read by nothing in `fleetOwner`: the only `now - newest >= claimStaleMs` comparison (`:62`) goes. Remove the field and its TSDoc line, and update the `fleetOwner` TSDoc, which says "answers `none` once its newest claim marker is at least `claimStaleMs` old". Then `readHeadOwner`'s `claimStaleMs` and `now` parameters go too, with its callers `auto-fixer.ts:497` and `auto-review.ts:264` and the `claimStaleMs` reading each passes (`auto-review.ts:331-338`, `auto-fixer.ts:923-931`) — check with grep that nothing else reads them before deleting. Keep `claimStaleMsOf` and `Claim stale after`: `next-deadline.ts` and `queue-reading.ts` still use the bound. If the removal grows past those files, keep the parameter and say so in the PR; do not leave a documented parameter that does nothing without saying that.

**Absent is not false.** `worktree: 'unread'`, `manifest: 'unread'` and `claims: 'unread'` stay `unread` and start nothing. A failed reading never becomes `none`.

### Done when

The plan's slice line names the tests. Write them first and watch them fail for the right reason:

- `packages/domain/test/fleet-scope.test.ts`: rewrite `answers none for a stale claim elsewhere and desk for a fresh one` (`:114-117`). A fresh claim (`NOW - 23 * HOUR`) with `worktree: 'absent'` and no manifest answers `none`. Catches a fix that drops the age test only for stale claims.
- Same file: a fresh claim with `worktree: 'here'` still answers `desk`. Catches a fix that ignores the worktree and breaks the hand-made-desk case.
- Same file: delete or invert `never stales a claim where the bound did not parse` (`:119-121`): with the bound gone from the rule, `claimStaleMs: null` must not matter. Catches a leftover `claimStaleMs === null` branch.
- `packages/domain/test/slice-pr-next.test.ts`: a conflicting row, owner from `fleetOwner` over a fresh claim with no tree and no manifest, head older than the hour, gives a `fixer` step with `evidence: 'conflict'`. Catches a `fleetOwner` fix that `fleetScope` or `deskGone` still undoes.
- Same file or `fleet-scope.test.ts`: the same row with `headSince` 59 min old answers `person-pushed-recently`. Catches a fix that removes the hour along with the age bound.

Plus: a changeset (`.changeset/*.md`, package `plot`, description first and `bumps:` block last; patch; optional `plan:` line). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; it selects the domain and fleet typechecks and related tests. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake; if that changes, pay for growth in the same change.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`; it records `→ #<number>` under `### Fixer owner` in the plan. Push the first real commit as soon as it exists. Claim the branch with the first push and do the work after.

### Scope guard

This branch owns `packages/domain/src/rules/fleet-scope.ts`, its tests, the `readHeadOwner` call chain named above in `packages/fleet/src/shared/auto-fixer.ts` and `auto-review.ts` with their unit tests, and one changeset. It does not own `slice-pr-next.ts` behaviour, `packages/board/**`, `auto-dispatch.ts` or `dispatch-verbs.ts` — the second slice and the restart question hold those. Plans in flight on the same files: `the-review-reads-the-fixer-scope` and `the-fixer-scope-reads-every-open-pr` are delivered work, read their briefs only for context.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
