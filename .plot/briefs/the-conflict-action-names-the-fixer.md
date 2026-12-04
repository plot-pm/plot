## Implementation brief — a-conflicting-pr-with-no-holder-gets-the-fixer (slice: Board conflict action)

- **Plan (canonical):** docs/plans/2026-12-04-a-conflicting-pr-with-no-holder-gets-the-fixer.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-conflict-action-names-the-fixer` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`, auto-review on)

This slice is the second of two. It waits on `bug/a-fresh-claim-with-no-holder-gets-the-fixer` (#3882), which merged 2026-12-04 11:50Z, so nothing waits on it and it waits on nothing.

### What to build

A conflicting PR shows a `Start work` button that dispatch refuses. The row menu's `Resolve conflict` item renders `StartWorkButton` (`packages/board/src/app/lib/agent-rows/menus.tsx`, case `'resolve-conflict'`) and is enabled for any conflicting branch (`delivery-view.ts`, `branchTail`, whose only reasons are no-conflict, no card and the dispatch binding). Dispatch refuses a branch whose ref already exists, and `restartWorker` refuses an open PR as `reached-review`. The DO cell `Resolve` (`delivery-row-form.ts`, `'merge-conflict'`) maps to `actionPlace('resolve-conflict') === 'pr'` (`delivery-link-targets.ts`) and only opens the PR, where Bitbucket resolves no conflict in its web UI. fleetd also logs `skipping claimed branch(es) a dispatch cannot start (ref already exists)` on every pulse for a branch whose PR is open (`packages/fleet/src/shared/auto-dispatch.ts`, from `skippedClaimedBranches` in `packages/domain/src/rules/auto-dispatch.ts`).

Build three things:

1. **`conflictActionOf`**, a domain rule in `packages/domain/src/rules/`, an arrow function with a factual TSDoc block. It reads the fixer's verdict for the row — `fixerPrNext`'s step or its `none` reason, which the delivery placement already computes — and returns the wording and the disabled reason. Cases: the fixer merges the default branch in (with the attempt's state where one runs); `desk-alive`; `budget-spent`; `attempted-on-this-head`; fleet stopped; a live worker on the branch (disabled with that reason).
2. **The menu item and the DO cell read it.** The `Resolve conflict` item is disabled with the reason and is never a `Start work` button. The DO cell states what the fixer does instead of offering `Resolve` as a link. Decide nothing in `.tsx`: wording and disabled state come from the domain value.
3. **`skippedClaimedBranches` leaves out a branch whose PR is open**, because the fixer owns it, not dispatch.

The plan is canonical. This brief is orientation.

### Settled decisions — do not re-derive them

- **No new fixer, no restart path.** The fixer already merges `origin/<base>`, never rebases and never force-pushes (`rules/fixer-start.ts`), on Bitbucket too. Plan §Reshaped: a separate "merge the default branch in" agent was rejected because v2.36.0 (`3698dcaf0`) shipped it. Letting a person's click `--restart` a conflicting open PR (eins78's proposal on #3727) is an open question the plan answers *no for this plan*: it changes `restartWorker`, `originResume` and `RESTART_FINAL_REFUSALS`. Do not touch those; a yes is its own plan.
- **Read the verdict, do not recompute it.** The delivery placement already computes the fixer step. A second derivation in the board would be a duplicate rule with no corpus test. Pass the existing value into `conflictActionOf`.
- **Every rendered state is a domain property** (CLAUDE.md, *The Layering Rule*). The assertion "a conflicting PR renders no StartWorkButton" is the one browser-side test; the wording and reasons are unit tests on the domain rule.
- **No hidden UI** (memory `no-hidden-ui`): the control always shows, disabled with the missing criterion, never removed.
- **Absent is not false.** A fixer verdict that did not read (no pulse, fleet not running) says so by name; it never reads as "the fixer will not act" or "no conflict".
- **Vocabulary:** write `Slice`, never `Wave`, in new code, and `Agent` for the actor. The code still says `wave` in `skippedClaimedBranches`; pass through, do not rename.
- **Functions you write are arrows.** Leave neighbouring declarations alone (the unit is the function, not the file).

### Done when

The plan's `## Done when` list, here its slice `tests:` comment, is the specification:

- Domain unit tests for each verdict (fixer runs, `desk-alive`, `budget-spent`, attempted on this head, live worker) give the wording and the disabled reason. Each test fails before the change because `conflictActionOf` does not exist.
- `row-menu-items.test.ts`: a conflicting PR renders no `StartWorkButton`. This catches an implementation that adds the reason text but leaves the old button mounted.
- `auto-dispatch` test: a claimed branch with an open PR is not in the skip line, and a claimed branch with no PR still is. The second half catches a filter that drops the line entirely.

Plus: a changeset (`plot` or `@plot-pm/board`, description first, `bumps:` block last), no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`), and the board-impact note in the plan stays true (no plan-format change). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI and a failure there comes back as a correction. Run no full suite and not `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` should not move.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit as `plot: <description>` or per the repo's convention for board changes.

### Scope guard

This branch owns: `packages/domain/src/rules/` (the new rule, `auto-dispatch.ts`, `delivery-row-form.ts`), `packages/board/src/app/lib/agent-rows/` (`menus.tsx`, `delivery-view.ts`, `delivery-link-targets.ts`), `packages/fleet/src/shared/auto-dispatch.ts` if the skip line needs a caller change, and their tests.

It does not own `fleet-scope.ts`, `slice-pr-next.ts`'s `conflictArm`, `auto-fixer.ts`, `dispatch-verbs.ts` or `fixer-start.ts` — slice 1 (#3882) changed the owner rule there and it is merged. Other plans in sprint `plot-builds-axsy` may touch `packages/board/src/app/lib/agent-rows/` (for example `a-released-version-reads-released-on-its-card`); rebase on `origin/main` before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
