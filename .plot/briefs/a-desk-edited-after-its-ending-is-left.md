## Implementation brief — a-person-amends-a-slice-in-review (slice: Edited after ending)

- **Plan (canonical):** `docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md` on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3979 merged
- **Branch:** `bug/a-desk-edited-after-its-ending-is-left` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the repo's `plot/review` channel
- **Order:** the slice above it, `bug/an-edit-hold-stops-a-second-writer`, merged as #3982 (`FreshAgentAskReads.editHeld` and `heldDecision` exist). Nothing waits on this slice; the amendment-heading slice below it is independent.

### What to build

On 2026-12-07 at about 15:34 fleetd started a fresh agent over the master agent's hand edits on two desks. It reset some of them on one branch and committed half-finished ones on the other (`6360e5c14` on `bug/a-claim-only-release-asks-the-pr-index`), and PRs #3971 and #3974 were closed. The cause: for an after-prompt `holding-work` ending, `endingAction` answers `start-fresh` on the first fresh session from `priorFreshSessions` alone, and nothing in that path tells a person's edit from the dead run's leftovers.

The edit hold from #3982 covers a person who says so. This slice is the second guard, for a person who did not. Add one reading, `editedAfterEnding: boolean | 'unanswerable'`, to `EndingActionReadings` (`packages/domain/src/rules/ending-action.ts`). `endingTableAnswer` answers `leave` where it is `true` or `'unanswerable'`, in two rows, each before `priorFreshSessions` is read:

- the `holding-work` row, after the `takeUpRefused` and merged-and-clean arms (a take-up refusal still answers `release-claim`; a merged, clean desk keeps its own answer);
- the `bound`/`unreadable`/`quiet` row, after the free-wait, merged and marker arms, and before `boundBranchHoldsWork`.

The reading is taken in `readFreshAgentCandidates` (`packages/fleet/src/server/entry/registryd.ts`), next to `heldFiles`, and passed through `freshAgentDecisions` into `endingAction`. Compare each dirty path's mtime with the ending file's mtime, which `asks.endingAt` already reads (`registryd-main.ts`, `stat(join(worktree, ENDING_FILENAME)).mtime`). Add the per-path mtime read to `FreshAgentAskReads` beside `endingAt` and wire it in `registryd-main.ts`; this is the one place the stat happens, and the domain rule takes the answer as a value. `EndingSchema` has no time field and this slice adds none.

Update the `endingAction` TSDoc: state what the new reading means and how it fails, in the factual style the domain package requires (no narration of this incident in the comment; that goes in the commit message).

### Decisions the plan settles — do not re-derive them

- **The ending file's mtime is the reference, not a time stored in the ending.** `EndingSchema` (`packages/domain/src/entities/ending.ts:254-262`) carries no time, and `asks.endingAt` already reads this mtime for every candidate. A rewrite of the ending by a later loop pass or by `killedWorkerEnding` moves the mtime forward, so an edit made before the rewrite reads as before it. Both rewriters are the loop or the supervisor, never a person, so the comparison still separates a person's later edit.
- **A deleted path is read through its nearest existing parent directory.** `git status` lists an uncommitted deletion, and the path no longer has an mtime. A deletion updates its parent directory's mtime, so that is the time of the change. Reading a deleted path as "unanswerable" would strand every desk whose last run only deleted a file; the plan's required test is that such a desk still gets its fresh session.
- **`'unanswerable'` only where a stat fails for a reason other than a missing path, or the ending's mtime cannot be read.** A missing path is the deletion case above, not a failure. `'unanswerable'` takes the arm of `true` (`leave`): a failed read must never point toward the starting action, the rule every reading in `endingAction` already follows. Absent is not false.
- **The reading covers the paths `Trees.dirtyPaths` lists, and no others.** That listing already excludes the worker's own records, `.plot/state`, `.omc/state` and generated bundles, so the loop's own files do not read as a person's edit. Do not add a second exclusion list.
- **`leave` writes no marker.** A marker into a desk a person may still be editing is the harm. The desk keeps its existing `holds unlanded work` finding (`agent-finding.ts`), so the board still shows it. Do not add a new finding or a new verdict word.
- **No gate and no hold file here.** The edit hold (#3982) and the gate question (`[question-hand-edit-gate]`) are other work. This slice reads the tree only.

### Done when

The plan's slice line is the specification. Assertions that exist because a naive implementation passes without them:

- `packages/domain/test/rules-ending-action.test.ts`: `holding-work` with `priorFreshSessions` 0 and `editedAfterEnding: true` answers `leave` (fails before with `start-fresh`); `'unanswerable'` answers `leave`; `false` keeps `start-fresh`. Add the same three for a `bound` ending whose branch holds work (it catches a fix applied to one row only). Keep one case proving a take-up refusal still answers `release-claim` with the reading `true` (it catches a guard placed above `takeUpRefused`).
- `packages/fleet/test/unit/fresh-agent-tick.test.ts`: a desk whose dirty file mtime is after the ending file's mtime starts no session; a desk whose only change is an uncommitted deletion, made before the ending was written, still gets its fresh session (it catches a reading that treats a missing path as `'unanswerable'` or as "newer"); a desk whose dirty file predates the ending still gets its session (it catches a reading that is `true` for any dirty tree).
- Every existing call of `endingAction` and every readings fixture compiles: the field is required on `EndingActionReadings`, so a caller that cannot read it passes `false` explicitly. The `hasManifest`-style filler readings at `registryd.ts` (the `dirtyTree: 'no'` fillers near the nothing-done and take-up paths) pass `false`, with a comment saying the row never reads it there.

Plus the repo's gates: a `.changeset/*.md` for `plot` with the description first and a `<!-- bumps: -->` block last. A changed domain source also builds the board bundles, but the PR must carry no generated bundle (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice touches no `.sh` file and should add none.

Code style: new functions are arrows. Domain rules take values and import nothing but `zod`; the stat lives in the fleet entry, not in `packages/domain/src/rules/`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/ending-action.ts`, its test, the readings in `packages/fleet/src/server/entry/registryd.ts` and `registryd-main.ts`, and `packages/fleet/test/unit/fresh-agent-tick.test.ts`. Other slices of this plan: `bug/an-amendment-names-its-own-heading` (worker loop, `prompt-env.ts`, worker prompts), `bug/amend-hands-a-slice-in-review-an-instruction` (new `amend-*` files, `continuation.ts`) and `bug/the-board-amends-a-slice-in-review` (board routes, controller gate). None edits `ending-action.ts`; `registryd.ts` is touched by the first slice only where it already merged. Do not edit `docs/plans/` or CLAUDE.md here: the plan's Notes assign CLAUDE.md to the last slice.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
