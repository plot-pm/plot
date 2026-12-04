## Implementation brief — a-deferred-branch-is-not-claimed-twice

- **Plan (canonical):** `docs/plans/2026-12-04-a-deferred-branch-is-not-claimed-twice.md` on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-deferred-branch-is-not-claimed-twice` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` on the PR (`Review: pr`)

One slice, one branch: nothing waits on it and it waits on nothing.

### What to build

When plan A marks a branch line deferred (`<!-- deferred: moved to plan … -->`) and plan B holds the same branch live, the board shows the branch as claimed twice. Issue #3730. `doubleClaimedBranches` (`packages/domain/src/rules/pulse.ts:90-105`) adds every plan that names the branch to a `Set` and never reads `branch.deferred`, so the handed-over slice reports two claimants. The same function's neighbours do read the flag: `sliceReadings` (`:70`, `b.deferred || …`) and `deliverablePlans` (`:245`, `!b.deferred`).

The change is one guard in the inner loop: skip a `branch` entry whose `deferred` flag is set before it joins `byBranch`. Two plans that both hold the branch live still report a double claim, and a branch both plans defer reports nothing. Three consumers read the result and need no edit, because the entry stops existing: `packages/board/src/server/fleet.ts:7283` and `:7864` (`claimedBy`), `packages/board/src/server/stuck.ts:217-221` (`state: 'double-claimed'`) and the wording "claimed twice" in `packages/board/src/app/lib/agent-rows/stuck.ts:141`. Re-read each at the commit you work from, and name any consumer that decides from the plan list directly instead of from this map. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Do not share `branchGivenUpBy` (`packages/domain/src/rules/branch-given-up.ts:40-52`), although the issue proposes it.** It answers `null` where any Active plan holds the branch live. In this case plan B holds it live, so the rule says "not given up" and the double claim stays. The question here is whether one line is deferred, which is the flag, and not whether the branch as a whole is given up.

**The guard goes in `doubleClaimedBranches`, not in its callers.** Three callers read the map. A filter in each would be three copies of one rule, and the next caller would miss it.

**A deferred line is not a claim, in either plan.** Do not add a rule that prefers the live plan or the later plan. The map holds only live entries; two or more live plans still collide.

**Rules carried over.** Absent is not false: leave `deferred` undefined for a line the parser does not mark, and treat it as live. The domain package takes an arrow function for any function you write, and a TSDoc block that states behaviour (what it returns, how the deferred flag changes it) without the history of the bug. Put the measurement in the commit message.

### Done when

The plan's `## Slices` test list is the specification: `pulse.test.ts` cases (`packages/domain/test/pulse.test.ts`, the `doubleClaimedBranches` describe at `:117`) and a `stuck-display.test.ts` case (`packages/board/test/unit/stuck-display.test.ts`). Lifted assertions a naive implementation would pass without:

- Plan A holds `feature/x` deferred and plan B holds it live gives **no entry**. This case fails before the fix; write it first and see it fail. It catches a guard placed after the `Set` insert, or one that only drops the deferred plan's name and leaves a one-name entry.
- Both plans live still names both plans, sorted. Catches a guard that ignores `deferred` on one side only or drops every shared branch.
- Both plans deferred gives no entry. Catches a guard that tests "any other plan is live" instead of the flag.
- The stuck display shows no "claimed twice" for the deferred case. Catches a fix in the rule that a consumer bypasses by reading plans itself.

Plus the repo gates. Add a changeset for `plot` (the domain rule ships in the board bundle, so check `.changeset` for the package name a neighbouring pulse fix used; it must be `plot` or `@plot-pm/board`, and `./scripts/check-changeset-packages.sh` refuses any other). Put the description first and the `bumps:` block last. No skill text changes, so a `bumps:` entry names only a skill whose SKILL.md you edit. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake. Do not commit a rebuilt bundle: `scripts/check-no-bundle-diff.sh` refuses it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`), which records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Commit style: `plot: <description>` for a domain change, with the measurement in the body.

### Scope guard

This branch owns `packages/domain/src/rules/pulse.ts`, `packages/domain/test/pulse.test.ts`, `packages/board/test/unit/stuck-display.test.ts` and one changeset. It does not touch `branch-given-up.ts`, `reap.ts` or `plot-reconcile-scan.sh`: the sibling deferred-slice work (`a-deferred-slice-keeps-its-branch`, `a-deferred-desk-with-a-pushed-head-is-reapable`, `a-deferred-row-answers-to-the-phase-too`) already has briefs on main and holds those. Verify at dispatch with `git branch -r` and `/plot-pulse` which of those still has a branch in flight. If you find something the plan did not anticipate, report it rather than improvising outside scope.
