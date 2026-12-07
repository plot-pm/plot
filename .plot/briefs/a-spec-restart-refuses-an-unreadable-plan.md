## Implementation brief — a-spec-restart-refuses-an-unreadable-plan

- **Plan (canonical):** docs/plans/2026-12-07-a-spec-restart-refuses-an-unreadable-plan.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3968 merged
- **Branch:** `bug/a-spec-restart-refuses-an-unreadable-plan` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`)

Single slice, no slice above or below it, no `waits:`.

### What to build

`plot-design restart <slug>` (`packages/board/src/server/entry/design.ts`, `restart`) deletes a spec branch that may hold written work. `planFileAt` answers `''` both where `git ls-tree` fails and where the tree holds no plan. In the `work` arm, `written` is false for a failed listing, a failed `showFile` and an empty spec alike. With no PR, `written === false` falls through to the `prMerged` check and `deleteRemoteBranch`. A branch whose plan read failed is deleted. Neither delete pins the tip, so nothing can restore it (the lease on `remoteSha` only stops a race).

Build four things:

1. **`specRestartArm` in `packages/domain/src/rules/design-work.ts`, beside `specIsEmpty`.** A pure arrow function (`export const specRestartArm = (…) => …`). It takes the readings the entry already makes (`specRef`, `runningHere`, the PR answer, the plan read as `{ kind: 'read', text } | { kind: 'missing' } | { kind: 'unreadable' }`, the merged answer) and answers one arm: `start`, `delete-then-start`, `pr-opened`, or a refusal word. Keep the existing refusals and their words (`unknown`, `running`, `open-pr`, `merged`) and add `plan-unreadable`. TSDoc states what the function returns and how it fails, with no history.
2. **`planFileAt` returns a three-way result** instead of `''`: a failed `ls-tree` is `unreadable`, a tree with no matching file is `missing`, otherwise the path. A failed `showFile` is `unreadable` too. `designCommitOf` also calls `planFileAt`; adapt it and keep its `''` answer (its own failure mode is out of scope).
3. **`restart` performs the arm the rule names and decides nothing itself.** `plan-unreadable` prints `plot-design: refused plan-unreadable: could not read the plan on 'idea/<slug>-spec' — nothing was deleted` and exits 1.
4. **Every delete pins first.** Both delete sites (the `claim-only` arm and the `work` arm's delete) resolve the tip through `remoteSha`, pin it through `PinnedTips` (`pinnedTipsFile({ cwd: repoRoot })` from `@plot-pm/domain/adapters/pinned-tips/pinned-tips-file`, as `reap.ts` does at its context build), and delete with the lease on that tip. `Context` gains a `pinnedTips: Pick<PinnedTips, 'pin'>` field. A tip that does not resolve (`unknown` or not ok) or a `pin` that fails refuses `unpinned` and deletes nothing, the word `loose-delete` uses. The success line names the pin ref (`refs/plot/reaped/<branch>/<sha>`) and prints the restore command.

### Settled decisions — do not re-derive them

- **A missing plan keeps today's delete arm.** The plan's open question `[question-missing-plan]` is answered no, by recommendation: the spec branch is cut from the default branch, which holds the plan, so a tree with no plan file means the branch never carried the plan. Its tip is pinned before the delete in any case. Do not make `missing` refuse.
- **The rule is a domain rule, not a branch in `design.ts`.** Layering: controller calls domain. A view of the arm that cannot be asserted without a git fixture is a rule not yet extracted. The domain test covers every arm, including `unreadable` against `missing`, with no git.
- **Reuse `PinnedTips`, add no new port or adapter.** The port, `pinnedTipsFile` and `refs/plot/reaped/<branch>/<sha>` exist. The domain purity gate allows `zod` only outside `adapters/`, so import the adapter from the entry, never from the rule.
- **Out of scope, stay open on #1836:** the second MEDIUM of #1931 (a failed `Design:` read becomes `''` in `designCommitOf`) and the LOW findings. Do not touch them.
- **Absent is not false; read the result, not the emptiness.** This bug is that rule broken once more: an empty string stood for both "failed" and "none". The three-way result is the fix; do not re-collapse it into a string or a boolean on the way to the rule.
- **Arrow functions.** Any function you write or rewrite is an arrow. Leave the file's neighbours alone.

### Done when

The plan's `## Done when` is absent; its slice line's `tests:` comment is the specification:

- `packages/board/test/unit/design-restart-unreadable.test.ts`, written first and failing first. Case 1: a spec branch with a written spec and no PR, where `git ls-tree` on the spec ref fails (a ref the fixture makes unreadable), exits 1 with `refused plan-unreadable` and the branch still exists on origin. Case 2: an empty spec deletes the branch and `refs/plot/reaped/idea/<slug>-spec/<sha>` holds the old tip. Case 3: `remoteSha` answers `unknown`, the restart refuses `unpinned` and deletes nothing. Base the fixture on `design-restart-written.test.ts` (bare origin, `contextOf`).
- `packages/domain/test/design-work.test.ts` covers `specRestartArm` for every arm, including `unreadable` against `missing`.

Assertions a naive implementation would pass without:

- **Case 1 asserts the branch still exists on origin, not only the exit code.** A restart that exits 1 after deleting would pass an exit-code check.
- **Case 2 asserts the pin ref resolves to the OLD tip**, read with `git rev-parse` in the repo, not that a pin call happened. A mock `pin` that returns ok would pass otherwise.
- **Case 3 asserts the branch survives**, because an implementation that pins nothing and deletes with a lease of `''` would pass a refusal-word check alone.
- The existing `design-restart-written.test.ts` builds a `Context` literal; it needs the new `pinnedTips` field and its `remoteSha` stub (`'unknown'`) now refuses. Update the fixtures; do not weaken the refusal to keep them as they were.

Plus the repo gates: update the `board/plot-design.mjs` row in `skills/plot/scripts/README.md` (about line 108) to name the `plan-unreadable` refusal and the pin before each delete (`scripts/check-helper-table.sh` is the gate). Add a changeset with the description first and the `bumps:` block last; the package is `@plot-pm/board` or `plot`, and `./scripts/check-changeset-packages.sh` checks it. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. Where one changes, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, stores no number and has no override.

Do not commit a rebuilt `board/plot-design.mjs`: a PR diff carries no generated bundle (`scripts/check-no-bundle-diff.sh`), and `main` builds its own.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/design-work.ts`, `packages/domain/test/design-work.test.ts`, `packages/board/src/server/entry/design.ts`, `packages/board/test/unit/design-restart-*.test.ts`, the `plot-design.mjs` row of `skills/plot/scripts/README.md`, and one changeset. The `plot-fleet/SKILL.md` line 123 names only the restart command and needs no change. The plan is the only slice of its plan, so no sibling branch holds these files; other plans in the sprint `plot-proves-axsy-unattended` may touch `design.ts` (the #1836 findings), which the scope above excludes.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
