## Implementation brief — a-merge-into-the-base-re-asks-open-mergeability (slice: Conflicting merge refusal)

- **Plan (canonical):** `docs/plans/2026-12-08-a-merge-into-the-base-re-asks-open-mergeability.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4039 merged
- **Branch:** `bug/a-conflicting-merge-refuses-by-name` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice waits on `bug/a-merge-into-the-base-re-asks-open-mergeability` (`waits:` line). That slice merged as #4045, so the owed map it adds is on `main`. Nothing waits on this slice. Issue: #4033.

### What to build

PR #4015 conflicted with `main` on 2026-12-08. GitHub answered `mergeable: CONFLICTING`, and the index row still read `mergeable`, so fleetd's conflict arm (`conflictStep`, `packages/domain/src/rules/slice-pr-next.ts:470`) never started a fixer. fleetd's merge arm called `mergeAt` at 17:23 and 17:46 and got `host-refused` both times. `mergeAt` had already read `prState`, whose `Pr.mergeable` carried `conflicting`, and then sent the merge to the host anyway, because `MergeRefusal` (`packages/domain/src/workflows/merge.ts:48`) has no conflict reason. The refusal also taught the index nothing: `mergeTick` keeps the `(PR, head)` pair in `refused` and skips it (`packages/fleet/src/shared/auto-merge.ts:322`, `:335`), and no reader asks the PR's mergeability again.

Slice 1 (#4045) closed the first half: the PR pass re-asks open rows after a merge into their base, with in-memory counts in `PrState.prMergeabilityOwed` (`Map<number, number>`, `packages/fleet/src/shared/pr-refresh.ts:89`; rules in `packages/domain/src/rules/mergeability-reask.ts`). This slice closes the second half, in two parts:

1. **`merge` refuses `conflicting`.** Add `'conflicting'` to `MergeRefusal`. In `merge()`, where the `pr` reading says `mergeable: 'conflicting'`, refuse by that name before the pinned merge call, and write no `pr-merge`. `mergeAt` then makes no `plot-host.sh pr-merge` call for it. The word is the host's answer in this call (`Pr.mergeable`, `packages/domain/src/entities/pr.ts:86`; `mergeable_of` maps `CONFLICTING`, `false` and `DIRTY` to `conflicting`, `plot-host.sh:714-715`). It is not a parse of a refusal message. `unknown` does not refuse: the host's own merge answer still decides.
2. **fleetd's merge arm owes the PR a re-ask.** In `mergeTick`, a `conflicting` or `host-refused` result adds the PR number to the PR pass's owed map with count `MERGEABILITY_REASK_PASSES` (3). A merged PR adds nothing. The index learns the conflict from the next listing's `mergeable` word through its one writer, `foldPrIndex`; the merge arm writes nothing to the index.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Refuse on the fresh `prState`, not on the index row.** The merge controller never trusts the stored row for a decision: `mergeAt` already asks the host, so the refusal is a function of a reading taken in this call. The index row is stale by up to 24 h, which is the failure this plan exists for. Do not read `PrIndexRow.mergeable` in `merge()`.
- **`unknown` must not refuse.** GitHub answers `UNKNOWN` while it computes mergeability after a base move. Refusing on it would stop merges for minutes after every merge into a base. Test that `unknown` still reaches the `pr-merge` call.
- **Where in `merge()` the refusal sits is yours to place, with one constraint.** It must come after the `pr-not-open`, `draft` and `head-moved` checks, so a closed, draft or moved-head PR keeps its existing refusal name, and before the checks, review and conversation reads reach their refusals only if you can show a test of ordering for both. Where two refusals could both apply, the existing tests that name the first one must keep passing unchanged.
- **The merge arm hands over; it does not write the index.** The owed map is the PR pass's in-memory state, `prState` in `registryd-main.ts:3646`. `mergeTick` runs from `runAutoMergePass` (`auto-merge.ts`), reached through `auto-writes.ts:132`, and `registryd-main.ts:3980` passes it per-daemon state like `notOpenHolds` (`registryd-main.ts:3684`). Thread the owed map the same way: a parameter the caller owns, defaulting to a fresh map, so existing call sites and tests compile unchanged. Do not import `PrState` into `auto-merge.ts`; pass the `Map<number, number>`.
- **One map, one writer per concern.** `nextMergeabilityOwed` (slice 1) is the only code that drops or ends a count. The merge arm only sets a count to 3. Do not add a second map, a second constant or a time bound.
- **While `plot-pr-reader.mjs` holds the reader lock, no fleetd merge arm runs, so nothing is owed through this path.** That is stated in the plan and is correct. Do not add an owed hand-over to the board's reader.
- **Not decided here, and not yours to settle** (plan Open Questions): whether 3 passes outlasts GitHub's computation, and how sprint bases read on Bitbucket (`--limit 49`). Report what you find; do not widen the count.
- **Out of scope:** `pr-refresh.ts` and `mergeability-reask.ts` belong to slice 1 and are done. Do not edit the re-ask block, the fold or the counts' rules. `plot-ask.mjs merge` gains the `conflicting` refusal through `mergeAt` with no code of its own; do not add a second check there. Do not touch `plot-host.sh`.
- **Carried rules.** Absent is not false: an `unknown` or missing `mergeable` never refuses. The index never says no. A persisted verdict is refused (`fleet.ts`): the owed count is in-memory. A refusal is the end of the action: nothing merges and no caller retries with the pin dropped. Merge refusals are named by their reason in the run-log line (`logMergeAttempt`), so the new reason must print there with no new code path.

### Done when

The plan's slice line is the specification. Assertions that exist because a naive implementation would pass without them:

- **`packages/domain/test/workflows-merge.test.ts`:** a `prState` answer with `mergeable: 'conflicting'` makes `mergeAt` refuse `conflicting` and make **no `pr-merge` call**. Assert the call list, not only the reason: a refusal that is returned after the host call would pass a reason-only test. This fails before the fix, because the `pr-merge` call runs. `mergeable: 'unknown'` still merges (catches refusing on any non-`mergeable` word). Add one case where a PR is both conflicting and draft, and name the refusal you chose and why.
- **`packages/fleet/test/unit/auto-merge.test.ts`:** a `conflicting` refusal and a `host-refused` refusal each add the PR number to the owed map with count 3. This fails before the fix, because the map stays empty. A merged PR adds nothing. A refusal for another reason (for example `checks-not-green`) adds nothing (catches owing on every refusal, which would spend the listing budget on PRs whose mergeability is not the problem). A `conflicting` refusal on a PR already owed with count 1 resets it to 3.
- Read the owed map the test passes in, after the tick, not a stub's call record, so the test fails with the hand-over missing.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. A changeset is required (shipped board behaviour changes): package `@plot-pm/board` or `plot`, description first, `bumps:` block last, then `./scripts/check-changeset-packages.sh`. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`). The slice adds no shell; if you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses growth that no removal pays for, and the gate counts commands, not lines. New functions are arrows. The TSDoc of `merge`, `mergeAt` and `mergeTick` names the new refusal and the hand-over. CLAUDE.md's *A Decision Reads The Index* already gained the mergeability re-ask sentence in slice 1; extend it by at most one clause naming the merge arm's hand-over, and run `./scripts/check-agents-md.sh --write` after any CLAUDE.md edit. A new `MergeRefusal` word may be listed in CLAUDE.md's merge-refusal prose only where that prose enumerates the words.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` on this branch's line in the plan's `## Slices` section; do not edit the plan by hand.

### Scope guard

This branch owns: `packages/domain/src/workflows/merge.ts`, `packages/fleet/src/shared/auto-merge.ts`, the wiring that passes the owed map in (`packages/fleet/src/shared/auto-writes.ts` and the `runAutoMergePass` call at `packages/fleet/src/server/entry/registryd-main.ts`), the two test files named above, a CLAUDE.md clause and its generated `AGENTS.md`, and one changeset. It does not touch `pr-refresh.ts`, `mergeability-reask.ts`, `pr-index.ts`, `slice-pr-next.ts`, `plot-host.sh` or `.github/workflows/ci.yml`. Other branches in flight that edit `merge.ts`, `auto-merge.ts` or `registryd-main.ts` collide in the same functions; run `git fetch` and check open PRs touching those files before the first push. `registryd-main.ts` is large, so keep the edit to the two call sites that pass the map.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
