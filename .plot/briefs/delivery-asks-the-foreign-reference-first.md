## Implementation brief — a-foreign-branch-is-asked-of-its-own-host (slice: Reference first)

- **Plan (canonical):** `docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md` on `main`
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/delivery-asks-the-foreign-reference-first` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

The plan's second slice, `docs/a-bare-foreign-branch-is-asked-here`, edits only skill and template text and does not depend on this one. Slices run in heading order, so it starts after this one merges.

### What to build

`mergedBranches` (`packages/board/src/server/controllers/deliverability.ts`, near `:163-222`) answers `merged` from `mergedRowByHead(held, branch)` before it reads the branch's `prRefs`. Measured 2026-12-04 (#2842): a foreign slice written `feature/x → other/repo#7` delivers with zero host calls when this repository's PR index holds a MERGED row whose head is also named `feature/x`. The index row belongs to a different repository's PR, so delivery can report a plan done while PR 7 of `other/repo` is still open.

The change is one reorder inside the `for` loop: a branch with `prRefs.length > 0` is answered from its references only (the existing `prState(ref.number, { repo: ref.repo })` arm), and the index lookup runs only for a branch with no reference. Keep every other arm and its order as it is: the `commits` arm stays first, the `prMerged(branch)` fallback stays last. Update the TSDoc on `mergedBranches` so it states the order as behaviour: a reference is asked of its own repository, the index is read for a branch with no reference. Put no decision history in the comment.

The plan walk already does this right (`plan-walk-branches.ts:599` reads the index only for `foreignRepo === null`; `plot-impl-status.sh:137-144` asks no index for an `owner/repo#N` reference). Do not touch either; this slice brings delivery in line with them.

### Decisions the plan settles — do not re-derive them

**The index lookup is skipped for a referenced branch; it is not demoted to a fallback.** A merged row in this repository's store says nothing about a PR in another repository, so it cannot confirm the reference, and a missing or open row cannot refute it. There is no order in which the index is useful for a referenced branch. Do not add a "both must agree" path.

**A bare foreign branch stays asked of this repository's host.** An arrow with no `#N` produces no reference (`cross-repo-reference.ts:41`), so such a branch has `prRefs.length === 0` and takes the index and `prMerged` arms, the same as a same-repo branch. Measured 2026-12-04: `deliverability.ts:185` reads this repository's index by name and `:219` calls `ports.host.prMerged(branch)`. Refusing an unreferenced `owner/repo:` line as `cannot-tell` is the plan's open question `[question-refuse-unreferenced-foreign]`, recommended against in this plan. It needs `branchesOf` to carry each line's foreign repository, and the free-prose `<repo>:` form is not read as foreign by `slice-foreign-repo.ts:74-83`. Do not build it here.

**The shell side needs no change.** `plot-impl-status.sh` already asks no index for an `owner/repo#N` reference. Do not edit any `.sh` file in this slice.

Rules carried over unchanged:

- The store never says no: a missing row, a non-MERGED row, or no store means *ask the host*. The reorder must not make the store answer for a referenced branch, and must not make an absent row mean `not-merged`.
- `unknown` wins over `not-merged`, which wins over `merged`, across a branch's references. Leave that fold as written.
- Read the exit code and the `ok` flag, not the emptiness of an answer.
- A function you write is an arrow. `deliverability.ts` is written as arrows; keep it so.

### Done when

The plan's slice test is the specification: a `deliverability.test.ts` case that fails before the fix — the store holds a MERGED row for head `feature/x`, the plan line is `feature/x` with an arrow reference to PR 7 of repository `other/repo`, and `prState(7, { repo })` answers OPEN. Delivery refuses naming `other/repo#7 (feature/x)`, and `prState` is called exactly once.

Lift these assertions, because a naive implementation passes without them:

- **Write the new case first and watch it fail for the right reason.** Before the fix the case is deliverable with zero `prState` calls. A case that fails on a fixture error proves nothing.
- **`prState` is called exactly once and receives `{ repo: 'other/repo' }`.** This catches an implementation that still reads the index first and then also asks the host, and one that asks the wrong repository.
- **The existing *"is deliverable with zero host calls when the store holds every branch MERGED"* still passes** for same-repo branches. This catches a reorder that sends every branch to the host.
- **A same-name branch with a reference whose PR is MERGED delivers, and the index is not what said so.** Make the store row absent or open in this case so only the reference can answer.

Plus: a changeset (`.changeset/*.md`, package `plot`, description first, `bumps:` block last, with `plan: docs/plans/2026-12-04-a-foreign-branch-is-asked-of-its-own-host.md`). Bump `plot` as `patch`; the board is shipped under that package. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints: the tests that name the changed file, the related tests and the typecheck of `packages/board`, and the gate scripts. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

The shell gate `scripts/check-shell-lines.sh` does not apply, because this slice touches no `.sh` file. A PR must carry no generated bundle diff (`scripts/check-no-bundle-diff.sh`); if `pnpm build:board` changes `skills/plot/scripts/board/*.mjs`, restore those paths before you push.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through the controller, never `gh pr create`:

```bash
../plot/scripts/plot-open-pr.sh          # current branch
../plot/scripts/plot-open-pr.sh --draft  # while still moving
```

The opener records `→ #<number>` on this branch's line under `### Reference first` in the plan. Never edit the plan by hand.

### Scope guard

This branch owns: `packages/board/src/server/controllers/deliverability.ts`, `packages/board/test/unit/deliverability.test.ts`, and the changeset.

The other slice of this plan, `docs/a-bare-foreign-branch-is-asked-here`, owns `skills/plot/SKILL.md`, `skills/plot-idea/SKILL.md` and `skills/plot/templates/plan.md`. Do not edit them here, and the repo-root `AGENTS.md` stays unchanged. Other branches of sprint `plot-builds-axsy` may touch `packages/board/src/server/controllers/`; re-read the current `mergedBranches` body after a rebase rather than trusting this brief's line numbers.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
