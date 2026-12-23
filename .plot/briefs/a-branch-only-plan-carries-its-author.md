## Implementation brief — a-branch-only-plan-carries-its-author

- **Plan (canonical):** `docs/plans/2026-12-07-a-branch-only-plan-carries-its-author.md` on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3988 merged
- **Branch:** `bug/a-branch-only-plan-carries-its-author` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the declared channel)

One slice, nothing above or below it, no `waits:` line.

### What to build

A plan that exists only on its own branch (`idea/*`, `feature/*`) has no author on the board. `refs.planAuthors` reads the author only from `origin/<default>` (`packages/domain/src/adapters/refs/refs-git.ts:1171`), so `readPlanEstate` writes `author: ''` for a branch-only plan on purpose (`board.ts:3685`), the card leaves `card.author` off (`board.ts:3227`), and `planOwnership` counts the plan for nobody under «Mine» when it has no `Assignee:` line. Git holds the answer: `git log origin/main..origin/idea/handoffs --diff-filter=A --format=%an -- docs/plans` answers `Max Albrecht`.

Add one port read, `Refs.branchPlanAuthors(base, tip, dir)` (`packages/domain/src/ports/refs.ts`). It answers each plan path under `dir` that a commit in `base..tip` added, mapped to that commit's `%an`. `refsGit` runs `git log <base>..<tip> --diff-filter=AR --name-status --format=@%H\t%an -- <dir>` and parses it with the existing `authorsOf` (`refs-git.ts:221`). `refs-fixture.ts` answers it from the fixture's commits and joins its `failing` list. Then carry the author through three consumers:

- The domain `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts`) gives each branch-plan entry an `author` (`''` where none is read). It asks `branchPlanAuthors(mainSha, origin/<branch>, planDir)` once per branch that contributes at least one picked plan, and for no other branch.
- The board's own `readBranchPlans` (`board.ts:1301`) does the same with `origin/<default>` as base, and `BranchPlan` (`board.ts:1177`) gains `author`. `buildBoard`'s estate (`board.ts:2651`) adds each staged branch plan's author to `planAuthors` where the default-branch map has no entry for the path. `readPlanEstate` writes `author: plan.author` in place of `''`.
- The served path adds `served.branchPlans[].author` the same way. `BranchPlansValueSchema` (`packages/domain/src/entities/snapshot.ts:176`) gains `author: z.string().optional()`, so a snapshot written before the change still parses and reads as no author.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**A separate operation, not `planAuthors` with a range string.** The walk cache keys `planAuthors` by one oid (`plan-walk-cache.ts`), so a range cannot go through it. `branchPlanAuthors` is cached by (base oid, tip oid, dir), as `conflictPaths` is (`plan-walk-cache.ts:408`).

**Cost follows the branch tips.** The board's read sits inside `collectBranchPlans`, whose result `branchPlanCache` holds under the branch tips plus the default branch's tip (`board.ts:1376`). An unchanged estate spawns no author read. Do not add a second cache.

**A failed read is no author.** A failing `branchPlanAuthors`, or no adding commit for the path, gives `author: ''` and a card with no `author`. The plan is still listed. Guess nothing from the branch name, the PR author or the plan text.

**The git author is the answer, even for an agent.** The author is the adding commit's `%an`; `People` resolves it or not, as for a merged plan. No heuristic maps an agent identity to a person.

**The default branch reading stays.** A plan on `origin/<default>` keeps `planAuthors`; a branch reading never replaces it. A branch-only plan is the only case that gains a value.

**Rename keeps the first author.** `--diff-filter=AR` with `authorsOf` means a plan renamed on its branch keeps the author who first added it.

**Open question in the plan:** a branch that merged the default branch into itself keeps the plan's adding commit in `base..tip`, because the plan is absent from the default branch. Decide whether a test for that shape is worth its cost; the range semantics probably carry it. Record the answer in the PR description.

### Done when

The plan's `## Done when` content is its slice's `tests:` comment, and it is the specification. Tests that must fail before the fix:

- `packages/domain/test/refs-git-reads.test.ts`: in a real temporary repository, a plan added on `idea/x` by author "Ada" after `origin/main` answers `{path: Ada}` for `branchPlanAuthors(origin/main, origin/x, docs/plans/)`. A plan on main is absent from the answer. A plan renamed on the branch keeps Ada. This catches an implementation that reads `HEAD` or the default branch instead of the range.
- `packages/domain/test/board-card-reads.test.ts`: `readBranchPlans` carries the fixture's author for a picked plan, `''` where `branchPlanAuthors` fails, and asks it once per contributing branch. The once-per-branch assertion catches a per-plan loop.
- `packages/board/test/unit/plan-estate-branch-owner.test.ts`: the branch-only Draft's `fieldsBySlug` author is the adding commit's author name (it is `''` before the fix), and its card from `buildBoard` carries `author`.
- `packages/domain/test/plan-walk-cache.test.ts`: a second `branchPlanAuthors` call with unchanged oids reaches the inner reader once.

Plus: update the comments at `board.ts:3587`, `board.ts:3616` and `fleet.ts:8223`, which state that a branch-only plan has no author, to name the branch read. Leave the `authors` TSDoc in `snapshot.ts:161` unchanged. Add a changeset (description first, `bumps:` block last, package `@plot-pm/board` or `plot`, `plan:` line naming this plan). Do not commit generated bundles (`scripts/check-no-bundle-diff.sh`). Domain code uses arrow functions and factual TSDoc.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay. If that changes, remove an equal number of shell commands elsewhere in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/ports/refs.ts`, `adapters/refs/*`, `workflows/board-card-reads.ts`, `workflows/plan-walk-cache.ts`, `entities/snapshot.ts`, `packages/board/src/server/board.ts`, `packages/fleet/src/shared/fleet-scan.ts` (only if the walk's `branchPlans` read needs it) and the tests above. No other slice of this plan exists. Other branches in flight on these files were not verified at dispatch; run `/plot-pulse` if a collision appears at merge.

Reported, not improvised: a change to plan format, template, helper scripts or `docs/plans` layout is outside this plan.
