## Implementation brief — an-old-merged-row-does-not-settle-a-reused-branch (slice: A merged branch name is not claimed again)

- **Plan (canonical):** `docs/plans/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4110 merged
- **Branch:** `bug/a-merged-branch-name-is-not-claimed-again` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` status)

Slice 1 of 2. The second slice, `bug/a-reused-branch-name-holds-its-slice`, waits on this one by heading order. It holds the slices that already carry a reused name. Do not build its hold here.

### What to build

A branch name whose PR merged is never claimed again. Today every reader that answers "did this branch land" reads the name, not the PR. A slice whose name an older merged PR already used reads as merged: the queue never starts it, and the plan walk can deliver its plan with the slice unbuilt. Measured 2026-12-15 over 906 plans on `origin/main`: 1462 slice branch names, 3 named by two plans each, all six plans Released. The case is latent. One path ends in a delivery and a remote ref deletion, which cannot be undone.

This slice removes the reuse at its source. Three claim paths refuse `branch-merged-before`, naming the branch and the PR number:

- the claim step in `packages/domain/src/workflows/agent-loop.ts` (the `desk-reset`, `plot: claim <branch>` commit and push sequence, near line 827). The refusal comes before the reset, so a refusal resets nothing and commits nothing.
- the dispatch controller (`packages/domain/src/workflows/dispatch-verbs.ts`, reached through `plot-dispatch-command.mjs --branch <branch>`).
- `restart`'s origin cut (`originResume`, `packages/domain/src/rules/origin-resume.ts`, reached through `plot-restart-command.mjs`).

The answer comes from one rule, so the three paths cannot disagree. A non-draft `MERGED` index row refuses with no host call (`indexMergedPr` in `packages/domain/src/rules/known-pr.ts` gives the number). A missing row asks `Host.prMerged(branch)`. A host that cannot answer refuses `unaskable`, and the next pass asks again.

`/plot-idea` flags a slice branch that already has a merged PR before the plan PR opens (`skills/plot-idea/SKILL.md`). The plan names `plot-ask.mjs branch-reuse` as the question behind the flag. That question belongs to slice 2. In this slice the flag asks the merged-PR question for the new plan's own branches only, through the existing host adapter, and slice 2 widens it.

### Decisions the plan settles — do not re-derive them

**`[decision-no-reuse]` Refuse the name, do not place the merge against the plan.** The round-2 design stored a `cutBase` per index row and read plan starts to date a merge against a plan. It needed a `PR_INDEX_VERSION` bump, `Refs.planStarts`, a dated host question and a plan anchor, and review still raised two HIGH findings: F5 (a sprint slice's claim range reads an earlier slice's claim) and F6 (a branch with a remote ref settles on the old merged head). Refusing the reuse removes the question both findings answer. Do not add a cut field, a version bump or a date bound.

**`[decision-refs-stay]` Merged remote refs stay until delivery.** `plot-release-refs.sh` remains the only deleter of a merged slice's remote ref, and the merge controller keeps `deleteBranch: false` (`merge.ts:825-826`). The ref is the delivery check's evidence and the reaper's pinned anchor. Delete-on-merge would add a second deleter. Do not touch it.

**The index never says no.** The index supplies `pr: 'MERGED'` and never `pr: 'none'`. A missing store, a missing row, a wrong-version store and a `complete: false` store all mean ask the host. Only a non-draft `MERGED` row is terminal. An `OPEN`, `CLOSED` or draft row is stale in either direction and gets the host's answer. Measured 2026-08-27: an empty result read as *no PRs* refused four fully-merged plans.

**The host answers `mergedAt`, never ancestry.** Use `Host.prMerged`, which asks "has any PR on this head merged". Never `git merge-base --is-ancestor`: it disagreed with the host on ten of ten merged branches on 2026-09-04.

**Not every claim is a slice claim.** fleetd's repair and revert branches (`repair-start-world.ts:81`, `revert-start-world.ts:167`) are not slice claims and do not take `branch-merged-before`. The release path (`releaseClaim`, `loose-delete`, the local-branch sweep) reads the index only to refuse and deletes nothing on a merged row. Leave all of them as they are.

**Own work is kept.** The claim step keeps a desk that holds its own unlanded work (`ownBranch` with `resetRefusals`): no reset, no claim commit. Place the refusal so a branch the agent already holds and has pushed work on does not start refusing mid-run. Settle where the refusal sits against that branch and write the reason in the PR body.

### Done when

The plan's slice 1 `tests:` annotation is the specification:

- The agent loop with an index row `MERGED` for `bug/x` and no remote ref refuses the claim as `branch-merged-before` naming the PR, and writes no claim commit. This fails before the change, because the claim commit is written.
- The same with no row and a `hostFixture` whose `prMerged` answers merged refuses with exactly one host call. With `prMerged` answering not-merged it claims. With `prMerged` failing it refuses `unaskable`.
- `plot-dispatch-command.mjs --branch bug/x` and `plot-restart-command.mjs` on a merged name refuse `branch-merged-before`.
- A repair branch claim is not refused. This catches an implementation that hangs the refusal on every claim instead of the slice claim.

The assertion on "exactly one host call" and the "no row and not-merged claims" case catch a naive implementation that refuses on any host question or asks the host on every claim, including claims the index already answers.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e`. Do not list a full suite.

The slice is TypeScript in `packages/domain`, so new functions are arrows. A TSDoc block states what the export does, its parameters, its return and how it fails, with no history. The reasoning goes into the commit message.

Where the slice touches a `.sh` file, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. Growth is paid for in the same change. The gate counts commands, not lines, and has no override. Prefer the rule in the domain, asked through a bundle.

Docs and changeset for this slice:

- TSDoc of `indexMergedHeads`, `indexSettlesBranch` and `mergeMemoOver`: a name is settled by its merged PR because a merged name is never claimed again. Slice 2 adds the hold for a reused name, so state only what this slice makes true.
- CLAUDE.md section "One Answer To "Did This Land"": a slice claim refuses a merged name. Then run `./scripts/check-agents-md.sh --write`.
- One changeset naming this plan on its `plan:` line, description FIRST and the `bumps:` block LAST.
- Do not run `pnpm build:board` and commit the result. A PR diff carries no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/workflows/agent-loop.ts`, `workflows/dispatch-verbs.ts`, `rules/origin-resume.ts`, a new rule in `rules/known-pr.ts` (or a sibling file) for the merged-name answer, their tests under `packages/domain/test/`, the controller wiring that supplies the readings, `skills/plot-idea/SKILL.md`, the CLAUDE.md paragraph, the changeset.

Slice 2 (`bug/a-reused-branch-name-holds-its-slice`) owns `reusedSliceBranches`, the `branch-name-reused` hold in the walk, queue, merge memo and delivery, `plot-release-refs.sh`, `plot-ask.mjs branch-reuse` and the `/plot-reconcile` section. Do not start any of it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
