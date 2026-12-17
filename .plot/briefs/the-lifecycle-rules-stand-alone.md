## Implementation brief — public-plot-narrows-to-planning (slice: Domain seam)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/the-lifecycle-rules-stand-alone` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice order: this slice follows `feature/board-loads-a-tab-extension` (#4264), `infra/planning-core-removal-gate` (#4268) and `infra/the-hook-splits-its-gates` (#4269), all on `main`. It comes before `infra/the-board-stands-without-the-fleet-package`, which waits on it. Nothing removes a file here.

### What to build

Cut the imports from 64 kept domain files into files the removal slices will delete, so that `packages/domain/src` outside `adapters/` holds no reference into the move set. Measured on `origin/main` at `867592ee5`, `./scripts/check-planning-core.sh` reports 295 references from `packages/domain/src` and 122 from `packages/domain/src/adapters`. This slice takes the first number to zero. The adapter number belongs to `infra/public-reads-ask-the-host`; do not touch the 20 adapter files.

The 64 files are listed in the plan under `### Seam files › Domain, cut by infra/the-lifecycle-rules-stand-alone`: 47 rules, 16 workflows, and `entities/card-facts`, `entities/worktree`, `ports/trees`, `transitions/sprint-member` and `src/index.ts`. The compiler produced that list with the corrected move set deleted. To reproduce it, delete the set in a throwaway worktree and run `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`. Treat the plan's list as the scope and the compiler as the check; a file the compiler flags that the list lacks is a finding to report, not a licence to widen the slice.

Each seam file keeps its public question and drops or inverts the removed input. The plan names the removed module per file, so read the entry before the file. Typical cuts:

- **Drop the input.** `delivery-placement` loses `main-run-blocked`; its release half moves into a new `release-placement.ts`.
- **Plan walk without the index.** `plan-walk-branches`, `plan-walk-assembly` and `board-view` read a merged slice from the merge subject and the host's `mergedAt`, never from `pr-index`, `bb-ledger`, `known-pr`, `foreign-pr-store` or `scan-listing`. `plan-walk-desks` reads no `agents` or `processes`.
- **Barrels.** `workflows/index.ts` and `src/index.ts` export nothing removed.
- **Gate split.** `controller-gate` follows `[decision-gate-split]`: the public half stays; the work half already lives in `work-gate` (#4269).
- **`release-approve` keeps `checked-review`.** Its `merge` import becomes `hand-merge` in `infra/public-reads-ask-the-host`, so here it only stops depending on what leaves. Do not write `hand-merge.ts` in this slice.

### Decisions the plan settles — do not re-derive them

- **A seam file stays public.** `[decision-seam]`: do not move a seam file into the set and do not delete one. `merge-subject.ts`, `entities/fleet.ts` (`PlanSchema`, `PlanSliceSchema`, `BranchSchema`, `SliceVerdictSchema`) and the other files under `**Kept although a glob above matches it**` stay, because the trial deletion showed a kept file needs each one. Check that list before you treat a glob match as removable.
- **The plan walk loses the index and keeps the evidence.** The ratchet for this is `plan-walk-branches` still settling a slice from a merge subject and from a host `mergedAt` with no index rows. A cut that makes the walk answer `not merged` where it had no index row regresses delivery. The index supplied `MERGED` and never `none` (CLAUDE.md, A Decision Reads The Index); removing it means *ask the host*, never *read absent as false*.
- **`merge-subject` stays terminal-only.** A subject settles a slice and never starts a delivery (`allSlicesConfirmed` reads a subject-only branch as `unknown`). Keep that when you re-wire the walk.
- **The release placement is a split, not a rewrite.** `delivery-placement.ts` answers what the Delivery tab places and what the release view places. The release half moves unchanged into `release-placement.ts`; `infra/remove-the-autonomous-rules` deletes the rest. The next slice, `feature/the-board-shows-a-release-view`, builds `releaseViewOf` over `release-placement.ts`, so keep its exports stable and named for the release question.
- **Kept ports and entities stay readable.** `ports/trees.ts` and `entities/worktree.ts` stay (booking worktrees). Cut only their `reapable` and `continue-lock` inputs.
- **No behaviour change for a kept caller.** The plan's test is: each seam rule's existing test passes with the removed input absent; `sprint-card`, `status-pill` and `release-card` answer the same words for every fixture that carried no fleet input.
- **Rules carried over.** Absent is not false. Read the exit code, not the emptiness. A failed read answers `unknown` or `unaskable`, never the safe-looking value.
- **Function style.** Every function you write or rewrite in `packages/domain` is an arrow (`export const f = (…) => …`). Do not convert a neighbour you only pass through. TSDoc states what an export does, its parameters, its return and its failure; the reasoning goes in the commit message.

### Done when

The plan's slice tests are the specification:

1. `check-planning-core.sh` over `packages/domain/src` without `adapters/` reports zero kept-to-set references. Fails before: the 64 files.
2. Each seam rule's existing test in `packages/domain/test` passes with the removed input absent.
3. `sprint-card`, `status-pill` and `release-card` answer the same words for every fixture that carried no fleet input.
4. `plan-walk-branches` still settles a slice from a merge subject and from a host `mergedAt`, with no index rows present.

Add the assertions a naive cut would pass without:

- **A plan-walk fixture with no index rows and a host `MERGED` answer.** A cut that deletes the host read together with the index read passes the type check and fails only here.
- **A plan-walk fixture with a merge subject and no ref.** It catches a cut that drops `merge-subject` along with `known-pr`.
- **`release-placement.ts` over a release fixture.** It catches a split that leaves the release half importing `delivery-placement`.
- **A barrel check:** `workflows/index.ts` and `src/index.ts` export no name from a removed file. The compiler catches an import of a deleted file; it does not catch a re-export that survives the deletion in a worktree where the file is present.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice carries no changeset (`[decision-major]`: only `docs/docs-describe-the-planning-core` adds one). `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, and if it does, remove shell elsewhere in the same change. The PR carries no generated bundle (`scripts/check-no-bundle-diff.sh`); `main` builds its own.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Where `## Plot Config` names a project board, the opener sets the PR to Ready.

### Scope guard

This branch owns `packages/domain/src/rules`, `workflows`, `entities`, `transitions`, `ports/trees.ts` and `src/index.ts`, the new `rules/release-placement.ts`, and the tests of those files under `packages/domain/test`. It does not own:

- `packages/domain/src/adapters/` — `infra/public-reads-ask-the-host` (20 files).
- `packages/board/**` and `packages/fleet/**` — `infra/the-board-stands-without-the-fleet-package`. Where a domain export you change has a board or fleet caller, keep the old export name working or report the caller; do not edit the board to follow.
- `workflows/hand-merge.ts`, `release-approvable.ts`, `release-prepare.ts`, `release-plan-rows.ts`, `unrecorded-slice-prs.ts`, `pr-maps.ts` — host reads belong to `infra/public-reads-ask-the-host`. Where they are on this slice's 64-file list, cut only the removed import named in the plan and leave the host read to the later slice.
- `scripts/planning-core-removals.txt` — do not flip a group to `removed`; no group is removed by this slice.

No other slice branch of this plan is in flight on `origin` at dispatch (checked 2026-12-16 with `git ls-remote --heads origin`). The next slice, `infra/the-board-stands-without-the-fleet-package`, waits on this one.

If you find something the plan did not anticipate, report it rather than improvising outside scope. If the compiler's list and the plan's 64 files disagree, report both lists.
