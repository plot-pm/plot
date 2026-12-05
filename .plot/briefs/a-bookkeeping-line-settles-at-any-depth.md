## Implementation brief — bookkeeping-commits-leave-main-settled (slice: Line depth)

- **Plan (canonical):** docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3928 merged
- **Branch:** `bug/a-bookkeeping-line-settles-at-any-depth` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review, `Review: pr`)

This is slice 1 of 3 and waits on nothing. `bug/a-run-less-bookkeeping-commit-names-no-culprit` waits on it, and `bug/a-bookkeeping-push-starts-no-main-ci` waits on both. Part 2 (the CI skip) is only safe once this slice has landed: a run-less record head reads `unknown`, and the 5-commit line then holds every merge.

### What to build

On 2026-12-05 eight record commits landed between 15:26:39 and 15:40:32. At 15:37:04 the line from the settled commit `a15db22bb` reached 6 commits, and #3919 (`plot/review` passed 15:36:48) waited until the run on `cc9f18bbb` reported `validate` green at 15:38:16. The cause is a limit of 5 on a line that changes only bookkeeping paths. Lift that limit to the walk depth of 50.

- `settledPast` (`packages/domain/src/rules/settled-past.ts:48`): replace `ANCESTOR_ASKS_MAX` with `ANCESTOR_WALK_DEPTH` (both in `rules/default-branch.ts:180-183`). The path judgement (`syncPathVerdict` over every commit's first-parent diff) stays as it is. Fix the TSDoc: it now says `more than ANCESTOR_WALK_DEPTH commits`, and it states what the function does, not why the number changed.
- `readUnsettled` (`packages/domain/src/workflows/unsettled-line.ts:27`): the `line.value.length > ANCESTOR_ASKS_MAX` test becomes `> ANCESTOR_WALK_DEPTH`. Cost per merge pass: one `firstParentCommits` call, at most 50 `commitFiles` calls, no host call.
- Memoize `commitFiles` by sha in the git adapter (`packages/domain/src/adapters/refs/refs-git.ts:871`), per process. A commit's diff never changes. The memo key must include `noRenames`, because `readUnsettled` asks with rename detection off and other callers (`release-world.ts`, `revert-start-world.ts`, `verify.ts`) ask with it on. Cache only an `ok` answer: a failed read must stay retryable, and a cached failure would turn a transient git error into a standing `unknown`.
- Do not touch `ANCESTOR_ASKS_MAX` in `packages/fleet/src/shared/default-branch-refresh.ts`. The refresh walk keeps its limit of 5 asks per refresh.
- CLAUDE.md, paragraph *"One hold reads a non-terminal answer…"*: add one sentence. A merge into the default branch passes a tip whose commits past a green `settled` commit, up to 50, change only Plot paths or the generated bundles. Then run `./scripts/check-agents-md.sh --write`.

### Decisions the plan settles — do not re-derive them

- **Depth 50 is safe, and the reason is the tree, not the count.** The limit of 5 justified itself as "a commit the walk never asked about might carry a concluded red run". For a line where every commit changes only bookkeeping paths, the code tree at the tip equals the code tree at the settled-green commit, so a red run on such a commit is a plan-data failure or a flake and cannot be about code. Where the walk does reach a red commit, `settled` turns red and `default-branch-red` holds as today. Do not add a second count limit, and do not make the depth a config key.
- **The judgement does not widen.** One path outside the set, a `..` path, or an unread diff (`'unknown'`) still refuses. A line of 51 refuses. The bundle paths stay in the set through `plotPathSetOf` (`packages/fleet/src/shared/auto-merge.ts:323`); do not change it.
- **The bound is the walk, not a new constant.** `ANCESTOR_WALK_DEPTH` is the depth the default-branch walk already reads (`default-branch-refresh.ts:246`). Reuse it by name.
- **`plot-ask.mjs merge` gets no memo benefit.** It runs once per call, so its 50-commit line costs about 50 local `git show` calls. The plan's open question `[question-memo-scope]` accepts this; do not build a persistent cache for it.
- **No other consumer changes.** `mergeAt` (`workflows/merge.ts:670`), fleetd's arm (`auto-merge.ts:506`) and `mergeArm` (`rules/slice-pr-next.ts:565`) call these two functions and need no edit. If one needs an edit, report it.
- Carried rules: absent is not false (`'unread'` and `'unknown'` refuse; they never read as covered); read the exit code, not the emptiness; a refusal is the end of the action.

### Done when

The plan's slice-1 test list is the specification. Each assertion below exists because a naive implementation passes without it:

- `packages/domain/test/settled-past.test.ts`: a line of 6 bookkeeping commits covers the head (the current row at line 57 asserts the opposite and changes); a line of 50 covers it; a line of 51 does not; a line of 6 with one code path does not. Catches a limit raised to "unbounded", and one that stops judging paths past 5.
- `readUnsettled` in the same file: a 50-commit line reads, a 51-commit line answers `'unread'`. Catches the second limit in `unsettled-line.ts` being left at 5 while `settledPast` moves.
- `packages/domain/test/workflows-merge.test.ts`: `mergeAt` merges past a 6-commit bookkeeping line, and refuses `default-branch-unsettled` past one with a code commit. Catches a fix in the rule that the controller never reaches.
- `packages/board/test/unit/merge-ports-carry-plot-paths.test.ts:152`: the row *"plot-ask merge refuses the cap tail of six commits"* moves from refused to covered, with `packages/board/test/fixtures/main-window-2026-11-24.ts` (the 6-commit interval at line 1250, and the doc comments at 707-711 that say "five") updated to match. Add a row that a 6-commit line with one code path still refuses.
- A memo test on the git adapter: the second `commitFiles(sha, { noRenames: true })` makes no second git call, the same sha with `noRenames` off is a separate entry, and a failed read is asked again.

Plus: a changeset for `plot`, description first and the `plan:` / `bumps:` comment last, naming `docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md`. Arrow functions for every function you write. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` should see no growth. Do not commit generated bundles (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`), which appends `→ #<number>` to this branch's line in the plan's `## Slices`. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/settled-past.ts`, `packages/domain/src/workflows/unsettled-line.ts`, `packages/domain/src/adapters/refs/refs-git.ts` (the `commitFiles` memo only), the four test files and the fixture above, CLAUDE.md and its `AGENTS.md` mirror, and a changeset.

Leave alone: `ANCESTOR_ASKS_MAX` and `default-branch-refresh.ts`, `revert-start.ts` and `revert-start-world.ts` (slice 2), `.github/workflows/ci.yml` (slice 3), and `plotPathSetOf`. No other plan's branch is known to touch these files at dispatch; slices 2 and 3 of this plan are cut after this one merges.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
