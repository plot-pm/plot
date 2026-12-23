# A branch-only plan carries its author

> A plan that exists only on its own branch takes its author from the commit that added it on that branch, so its card, its owner fields and «Mine» name the person who wrote it. A plan on the default branch keeps today's reading.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #3987
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3988 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-branch-only-plan-carries-its-author`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- A Draft plan that exists only on its own branch shows its author on the board, and «Mine» counts it for that person. The author is the git author of the commit that added the plan on that branch.

<!-- Board impact: the plan card's `author` and the fleet rows' owner `author` gain a value for a branch-only plan; no new field, no rendering change. fleetd's snapshot `branchPlans` entries gain an optional `author`. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `60a62ffff` on 2026-12-07.

- **The author is read on the default branch only.** `refs.planAuthors` runs `git log <ref> --diff-filter=AR --name-status --format=@%H\t%an -- <dir>` (`packages/domain/src/adapters/refs/refs-git.ts:1171`). Every caller passes `origin/<default>`: the card reader (`packages/board/src/server/board.ts:2652`), the owner-field reader `readPlanEstate` (`board.ts:3620`), and fleetd's plan walk (`packages/fleet/src/shared/fleet-scan.ts:758`), whose answer the board's served path reads as `served.authors` (`board.ts:2889`).
- **A branch-only plan therefore has no author.** `readPlanEstate` writes `author: ''` for it on purpose (`board.ts:3685`), and `fleet.ts:8223` documents the gap. The card leaves `card.author` off (`board.ts:3227`).
- **Git holds the answer.** `git log origin/main..origin/idea/handoffs --diff-filter=A --format=%an -- docs/plans` answers `Max Albrecht`, and so does the same read on `feature/the-board-serves-under-a-path`.
- **«Mine» reads the author.** `planOwnership` (`packages/domain/src/rules/ownership.ts`) counts a plan for its assignee, author and approver, so a branch-only Draft with no `Assignee:` line is nobody's.

## Design

### Approach

- **`[decision-range-read]` One new port read, one call per branch.** `Refs.branchPlanAuthors(base, tip, dir)` (`packages/domain/src/ports/refs.ts`) answers each plan path under `dir` that a commit in `base..tip` added, mapped to that commit's `%an`. `refsGit` implements it as `git log <base>..<tip> --diff-filter=AR --name-status --format=@%H\t%an -- <dir>` and parses it with the existing `authorsOf`, so a plan renamed on its branch keeps the author who first added it. `refs-fixture.ts` answers it from the fixture's commits and joins the `failing` list. It is a separate operation and not `planAuthors` with a range string, because the walk cache keys `planAuthors` by one oid.
- **`[decision-read-where-the-plan-is-picked]` The branch read sits beside the plan read.** Each branch-plan entry gains an `author` (`''` where none is read). The domain `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts`) asks `branchPlanAuthors(mainSha, origin/<branch>, planDir)` once for each branch that contributes at least one picked plan, and only for those branches. The board's own `readBranchPlans` (`board.ts:1301`) does the same with `origin/<default>` as base, and `BranchPlan` (`board.ts:1177`) gains `author`.
- **`[decision-bounded-cost]` The cost follows the branch tips.** The board's read sits inside `collectBranchPlans`, whose result `branchPlanCache` holds under the branch tips plus the default branch's tip, so an unchanged estate spawns no author read. fleetd's read goes through the walk cache, which keys `branchPlanAuthors` by (base oid, tip oid, dir) as it keys `conflictPaths`. A plan the default branch carries is not a branch plan and costs nothing new.
- **`[decision-consumers]` Three consumers read the entry's author.** `buildBoard`'s estate (`board.ts:2651`) adds each staged branch plan's author to `planAuthors` where the default-branch map has no entry for the path. `readPlanEstate` writes `author: plan.author` for a branch-only plan in place of `''`. The served path adds `served.branchPlans[].author` the same way; `BranchPlansValueSchema` (`packages/domain/src/entities/snapshot.ts:176`) gains `author: z.string().optional()`, so a snapshot written before the change parses and reads as no author.
- **`[decision-failure]` A failed read is no author.** Where `branchPlanAuthors` fails, or names no adding commit for the path, the entry's `author` is `''` and the card carries no `author`. The plan is still listed. No other source is asked, and no author is guessed from the branch name, the PR author or the plan text.
- **`[decision-agent-identity]` The git author is the answer.** Where an agent made the adding commit under another identity, the author is that commit's `%an`, as on the default branch today. `People` resolves it or not, exactly as for a merged plan; no heuristic maps an agent identity to a person.
- **`[decision-default-unchanged]` The default branch reading stays.** A plan on `origin/<default>` takes its author from `planAuthors` as today, and a branch reading never replaces it.

### Open Questions

- [ ] `[question-merge-commit]` A branch that merged the default branch into itself keeps the plan's adding commit in `base..tip`, because the plan is absent from the default branch. Is a test for that shape worth its cost, or does the range semantics carry it?

## Slices

### Branch author

- `bug/a-branch-only-plan-carries-its-author` — `Refs.branchPlanAuthors` reads each branch-only plan's adding commit on its branch, and the card, the owner fields and the served path carry that author <!-- builds: Refs.branchPlanAuthors, the branch-range plan author read --> <!-- tests: tests that fail before the fix. packages/domain/test/refs-git-reads.test.ts: in a real temporary repository, a plan added on idea/x by author "Ada" after origin/main answers {path: Ada} for branchPlanAuthors(origin/main, origin/x, docs/plans/); a plan on main is absent from the answer; a plan renamed on the branch keeps Ada. packages/domain/test/board-card-reads.test.ts: readBranchPlans carries the fixture's author for a picked plan, '' where branchPlanAuthors fails, and asks it once per contributing branch. packages/board/test/unit/plan-estate-branch-owner.test.ts: the branch-only Draft's fieldsBySlug author is the adding commit's author name (fails before the fix with ''), and its card from buildBoard carries author. packages/domain/test/plan-walk-cache.test.ts: a second branchPlanAuthors call with unchanged oids reaches the inner reader once --> → #3992

## Notes

Created on 2026-12-07 from issue #3987.

**Issue correction:** the issue lists `plot-runs-as-typescript-on-node-26` and `the-board-installs-as-an-app` under `feature/`. On `origin` both are `idea/` branches (`idea/plot-runs-as-typescript-on-node-26`, `idea/the-board-installs-as-an-app`); `feature/the-board-serves-under-a-path` is the one `feature/` branch.

**Docs to update:** the comments at `board.ts:3587` and `board.ts:3616`, and `fleet.ts:8223`, state that a branch-only plan has no author; each changes to name the branch read. The `authors` TSDoc in `snapshot.ts:161` is unchanged, because it describes the default-branch reading.
