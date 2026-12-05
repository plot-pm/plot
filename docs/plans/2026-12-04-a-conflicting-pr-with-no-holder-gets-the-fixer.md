# A conflicting PR with no holder gets the fixer

> The fleet's conflict fixer acts on a PR whose branch no worktree, manifest or worker holds, whatever the claim marker's age, and the board's conflict action names what the fixer does instead of offering a Start work that dispatch refuses.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3642, #3727
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/a-fresh-claim-with-no-holder-gets-the-fixer`
- **Started:** 2026-12-04, Jan Wloka, `bug/the-conflict-action-names-the-fixer`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- The conflict fixer starts on a PR whose head branch carries a fresh claim marker where no worktree on this machine and no registry manifest holds the branch, instead of waiting until the claim is 24 h old.
- The board's `Resolve conflict` item and the DO cell of a conflicting PR say whether the fleet fixer merges the default branch in, or why it does not, instead of a Start work button that dispatch refuses for an existing ref.
- fleetd no longer logs `skipping claimed branch(es) a dispatch cannot start (ref already exists)` for a branch whose PR is open.

<!-- Board impact: the row menu item and the DO cell of a conflicting PR change wording and action. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- **#3642, a fresh claim with no holder reads as a live desk.** `fleetOwner` (`packages/domain/src/rules/fleet-scope.ts:54-62`, renamed from `fixerOwner` in `954030f91`) answers `desk` for a claim marker younger than `Claim stale after` where no worktree exists here (`:60-62`). `auto-fixer.ts:501` reads a desk with no tree as `{ dead: false, why: 'elsewhere' }`, and `conflictArm` (`packages/domain/src/rules/slice-pr-next.ts:438`) answers `none('desk-alive')`. An empty worktree on this machine makes the same branch read dead and the fixer starts, so the hold depends on a directory, not on an agent. Measured 2026-11-21 on #3618 and #3626.
- **#3727, the fleet half is the fixer.** `conflictArm` (`slice-pr-next.ts:431-441`) starts a fixer that merges `origin/<base>`, never rebases and never force-pushes (`rules/fixer-start.ts:84-98`), on Bitbucket too (`plot-host.sh:2195`, `auto-fixer.ts:719`). It covers a PR opened outside the fleet with no claim marker once the head is 1 h old (`fleet-scope.ts:159-162`). The gap left is #3642's fresh-claim case.
- **#3727, the board half still holds.** `actionPlace('resolve-conflict')` returns `'pr'` (`packages/board/src/app/lib/agent-rows/delivery-link-targets.ts:134`), so the DO cell `Resolve` (`packages/domain/src/rules/delivery-row-form.ts:294`) only opens the PR, and Bitbucket resolves no conflict in its web UI. The menu item renders `StartWorkButton` (`menus.tsx:641-646`), enabled for any conflicting branch (`delivery-view.ts:356-357`), and dispatch refuses an existing ref. `auto-dispatch.ts:414` logs the skip on every pulse. `restartWorker` refuses an open PR as `reached-review` (`packages/domain/src/workflows/dispatch-verbs.ts:234-238`).

## Design

### Approach

- **No holder means no owner.** `fleetOwner` answers `none` where `worktree === 'absent'`, `manifest === false` and a claim marker exists, whatever its age. A claim with a worktree here keeps the current rule. The person-quiet hour (`PERSON_QUIET_MS`) still holds a head pushed in the last hour, and an agent on another machine pushes, so its head stays inside that hour while it works.
- **The board names the fixer.** A domain rule reads the fixer's verdict for the row (`fixerPrNext`'s step or its `none` reason, already computed for the delivery placement) and gives the menu item and the DO cell one of: the fixer merges the default branch in (with the attempt's state where one runs), or the reason it does not (`desk-alive`, `budget-spent`, `attempted-on-this-head`, fleet stopped). The item is disabled with that reason and is never a Start work button. A live worker on the branch keeps the item disabled with that reason.
- **The skip line drops open-PR branches.** `skippedClaimedBranches` leaves out a branch whose PR is open, because the fixer, not dispatch, owns it.

### Open Questions

- [ ] `[question-other-machine]` Does a fresh claim with no local holder ever belong to an agent on another machine that has gone quiet for over an hour? Recommended: accept it. The claim marker names no machine (`plot: claim <branch>` carries no host), so nothing can tell, and a working agent pushes within the person-quiet hour. A person who runs two fleets on one repository can raise `PERSON_QUIET_MS` or keep a worktree on both machines.
- [ ] `[question-restart-on-open-pr]` Should a person's click hand a conflicting open PR to a new worker through `--restart`, as eins78's comment on #3727 proposes? Recommended: no, for this plan. The fixer already does that merge under a budget, and allowing restart past `reached-review` changes `restartWorker`, `originResume` and `RESTART_FINAL_REFUSALS`. A person decides; a yes becomes its own plan.

## Slices

### Fixer owner

- `bug/a-fresh-claim-with-no-holder-gets-the-fixer` — `fleetOwner` answers `none` for a claimed branch with no worktree here and no manifest, whatever the claim's age <!-- tests: domain tests that fail before the fix: fleet-scope.test.ts inverts "answers none for a stale claim elsewhere and desk for a fresh one" so a fresh claim with no tree and no manifest answers none; a fresh claim with a worktree here still answers desk; slice-pr-next.test.ts: a conflicting row with a fresh claim, no tree and no manifest gives a fixer step; a head pushed in the last hour still answers person-pushed-recently --> → #3882

### Board conflict action

- `bug/the-conflict-action-names-the-fixer` — the row menu's `Resolve conflict` item and the DO cell read the fixer's verdict for the PR and show it, disabled with its reason, and `skippedClaimedBranches` leaves out a branch with an open PR <!-- builds: conflictActionOf, the conflict action a row offers --> <!-- tests: domain unit tests for each fixer verdict (fixer runs, desk-alive, budget-spent, attempted on this head, live worker) give the wording and disabled reason; row-menu-items.test.ts: a conflicting PR renders no StartWorkButton; auto-dispatch test: a claimed branch with an open PR is not in the skip line --> → #3891

## Notes

Created on 2026-12-04 from the Should items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** both slices Should, the tier of #3642 and #3727 in the sprint. Both slices are small and fit before 2026-12-12.

**Reshaped after checking main:** #3727's fleet half is done by the conflict fixer (v2.36.0, `3698dcaf0`), so the plan does not build a separate "merge the default branch in" agent. It closes the fixer's fresh-claim gap (#3642) and makes the board say what the fixer does.
