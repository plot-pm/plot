## Implementation brief — main-takes-a-second-merge-before-the-first-settles

- **Plan (canonical):** docs/plans/2026-12-10-main-takes-a-second-merge-before-the-first-settles.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4132 merged
- **Branch:** `bug/main-takes-a-second-merge-before-the-first-settles` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is reviewed through the `plot/review` status.

One slice, one branch. Nothing waits on it and it waits on nothing. The rule, its three callers and the two refusal names change together, because a caller that keeps `settledPast` refuses what another admits.

### What to build

Issue #4128 reports one merge per 15 to 20 minutes. The cause, measured on 2026-12-10: the merge commit `b4bf616` (#4117, 20:00:41Z) changes code outside `plotPathSetOf`, so `settledPast` answers false until a later commit settles. `slicePrNext` then holds `merge-in-flight` and `mergeAt` refuses `default-branch-unsettled` until that commit's own `validate` (16 minutes or more) concludes. #4121 waited behind it. Four code PRs merged in 18:18Z to 20:00Z, 2.4 per hour.

Build the deferred slice 4 of `docs/plans/2026-11-17-main-merges-more-than-one-pr-per-ci-run.md` (read its step 4, lines 76-97, as the design):

1. New pure rule `stackVerdict(unsettled, prPaths, mergeTree, pathSet)` in `packages/domain/src/rules/stack-verdict.ts`, arrow function, readings as values. It answers `settled` (every unsettled commit is in the path set, today's `settledPast` answer), `admit`, `stack-full`, `paths-overlap` (naming the shared paths and the commit), or `merge-in-flight` where the line, the PR's paths or the merge-tree is unread.
2. A commit counts toward the depth when its first-parent diff has a path outside the path set, merge or not. Bookkeeping, bundle and plan-only merge commits do not count. Depth is a domain constant: 1 counted commit below the PR, so at most 2 PR merges are unsettled after it lands.
3. Replace the `settledPast` call at the three sites with `stackVerdict`: `mergeArm` (`packages/domain/src/rules/slice-pr-next.ts:689`), `merge()` (`packages/domain/src/workflows/merge.ts:466`) and `mergeAt` (`merge.ts:731`). Keep `settledPast` as the `settled` branch's answer so its test file stays valid.
4. Add the two readings the rule needs. `Refs.headChanges(row.headSha)` (`ports/refs.ts:331`) gives the PR's paths and `Refs.conflictPaths(<tip>, row.headSha)` (`:345`) gives the merge-tree. Read both only for a PR that passed every earlier hold: 2 local git calls, no host call. fleetd's tick builds its readings in `packages/fleet/src/shared/auto-merge.ts` near line 557 (`readUnsettled`, `pathSet`); `mergeAt` gets them through its ports. `mergeArm` stays pure over readings.
5. Add `stack-full` and `paths-overlap` to the board's refusal table, which renders refusals by name.
6. Amend the CLAUDE.md paragraph "One hold reads a non-terminal answer, and the exception is its reversibility": a merge into the default branch passes a tip whose commits past a green `settled` commit are bookkeeping-only, or include at most 1 counted code commit with disjoint paths and a clean merge-tree; name `stack-full` and `paths-overlap`. Then run `./scripts/check-agents-md.sh --write`, because `AGENTS.md` mirrors the file.

### Settled decisions — do not re-derive them

- **Stacking needs a green, fresh, not-stale reading.** `settled.state` is `green` and `defaultBranchAgeMs` is within `Checks wait`. A red, stale or unread reading holds exactly as today (`default-branch-red`, `default-branch-stale`, `default-branch-unsettled`).
- **A repair merge never stacks.** `repairMergeVerdict` admission keeps today's `settled.sha === headSha` requirement (the `repairAdmitted` flag at `slice-pr-next.ts:681-689` and `admitted` at `merge.ts:466`). A test must pin this; a naive replacement of `covered` would let it stack.
- **The 5-commit walk limit holds** (`ANCESTOR_ASKS_MAX`, `rules/default-branch.ts:118`): inside it every unsettled commit was asked in the refresh that wrote the reading. More than 5 unsettled commits answers `stack-full`.
- **Rejected: `cancel-in-progress: true` for a push to main.** `.github/workflows/ci.yml:70-78` records a median push gap of 1.9 minutes against a full run of at least 19.9 minutes, so a head would almost never conclude. Rejected: a separate concurrency group for bookkeeping pushes — the group is evaluated before the `select` job knows which paths changed, and #3940 (`paths-ignore`) was reverted in `d77dc98b1` because the plan-shape gates read those pushes. `ci.yml` stays unchanged, including the comment above `concurrency`. A test reads `ci.yml` and fails if `cancel-in-progress` for a push is not `false`.
- **Rejected: stacking only PRs that touch disjoint packages.** The package graph is a chain (board → fleet → domain) and the shell scripts run bundles built from all three, so package disjointness admits almost nothing. Disjoint paths plus a clean merge-tree stay because they make the revert of the lower PR apply over the upper one.
- **The bundle commit needs no change.** It is already in `plotPathSetOf` through `shippedPathsOf`. A line of one merge commit and one bundle commit with a disjoint PR answers `admit`; a line of the bundle commit alone answers `settled`.
- **Out of scope:** shortening `validate` (its own plan, own measure); a config key for the depth; any edit to the Released 2026-11-17 plan.
- **Rules carried over:** absent is not false — an unread line, PR diff or merge-tree answers `merge-in-flight`, never `admit`. The domain takes readings as values and imports no port. A `Refs` read that fails is `unaskable`, not "no overlap".

### Done when

The plan's `## Slices` `<!-- tests -->` comment is the specification. Each test must fail before the change:

- `packages/domain/test/stack-verdict.test.ts`: one code commit plus two bookkeeping commits with a disjoint PR → `admit`; two code commits → `stack-full`; a shared path → `paths-overlap` naming path and commit; unread line, unread PR diff and unread merge-tree → `merge-in-flight`; bundle and plan commits alone → `settled`; a plan-only PR merge does not count. Fails before: the module is missing.
- `packages/domain/test/slice-pr-next.test.ts`: green fresh reading, one unsettled code commit, disjoint PR → `merge`; red → `default-branch-red`; stale → `default-branch-stale`; a repair-admitted merge still requires `settled.sha` equal to the head. Fails before: `merge-in-flight`.
- `packages/domain/test/merge.test.ts`: `mergeAt` refuses `stack-full` and `paths-overlap` with the arm's reasons and merges the disjoint case. Fails before: `default-branch-unsettled`. Assert that fleetd's arm and `plot-ask.mjs merge` refuse with the same reason (`[question-plot-ask]`).
- `test/reconcile/*.test.mjs`: `ci.yml` keeps `cancel-in-progress: false` for a push to main.

Also: add the changeset (`'plot': patch`, description first, `bumps:` block last, `plan:` line inside the block). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Do not run `pnpm run test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bite; if that changes, pay for growth in the same change. Do not commit a rebuilt board bundle (`scripts/check-no-bundle-diff.sh`).

Throughput expectation, for the PR body only: up to 2 merges per `validate`, about 3.7 per hour at 16 minutes against 2.4 measured. The proof is the unit tests; the hourly figure is read later from `mergedAt` over a working day with at least 6 PRs ready.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/stack-verdict.ts` (new), `rules/slice-pr-next.ts`, `rules/settled-past.ts` (TSDoc only), `workflows/merge.ts`, `packages/fleet/src/shared/auto-merge.ts`, the board's refusal table, their tests, `CLAUDE.md` and `AGENTS.md`, and one changeset. Open PRs touching nearby ground at dispatch: #4121 `the-default-label-refusal-names-its-own-stop` and #4119 `one-open-listing-per-fleetd-pass` — check their diffs against `merge.ts` and `auto-merge.ts` before you rebase. If you find something the plan did not anticipate, report it rather than improvising outside scope.
