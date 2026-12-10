## Implementation brief — a-merge-into-the-base-re-asks-open-mergeability (slice: Base-move re-ask)

- **Plan (canonical):** `docs/plans/2026-12-08-a-merge-into-the-base-re-asks-open-mergeability.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4039 merged
- **Branch:** `bug/a-merge-into-the-base-re-asks-open-mergeability` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

`bug/a-conflicting-merge-refuses-by-name` waits on this slice (`waits:` line). Nothing above this slice waits on it. Issue: #4033.

### What to build

PR #4015 conflicted with `main` after the day's merges on 2026-12-08. GitHub answered `mergeable: CONFLICTING`, while the index row in `.git/.plot/state/index/github.json` read `mergeable: "mergeable"` and fleetd's conflict arm never started a fixer (the merge arm was refused `host-refused` at 17:23 and 17:46). Cause: `conflictStep` reads only the row's `mergeable` (`packages/domain/src/rules/slice-pr-next.ts:470`), and a merge into a base changes a PR's mergeability without moving its `updatedAt`, so the delta never re-reads the row until the 24 h full read (`PR_FULL_READ_MS`, `packages/fleet/src/shared/pr-refresh.ts:373`).

The change, on top of the re-ask block that already exists in `pr-refresh.ts` (the `window.since !== null` branch, around `:1589`, which unions `pendingOpenPrNumbers` and `reviewReaskPrNumbers` and asks one `pr-list --state open --rich` listing):

1. `mergeabilityOwedOf(held, answered)` in `packages/domain/src/rules/pr-index.ts`: compares the stored index with this pass's answered rows and returns each base that gained a MERGED row the store did not hold as MERGED. No host call.
2. `nextMergeabilityOwed` (same package, pure): the per-number owed count step. A moved base owes its open, non-draft rows `MERGEABILITY_REASK_PASSES` = 3 re-asks. The count drops by one per pass and ends at 0, at a `conflicting` answer, or where the row is no longer OPEN. A new merge into the same base resets it to 3.
3. The owed map lives in `PrState` (`freshPrState`, `pr-refresh.ts:107`), in memory only, like `prPendingReaskStreak` and `prReaskAt`. Never in the index.
4. The owed numbers join the existing re-ask set, so one listing answers them with the pending and review numbers. Owed numbers bypass `pendingReaskNumbers`' slow schedule (`packages/domain/src/rules/pending-reask.ts:22`); their bound is the pass count. The pass makes at most one listing call, and none extra where the re-ask already runs.
5. The fold for an owed row writes only the listing's `mergeable` word. An `unknown` answer keeps a stored `mergeable` or `conflicting` and the count still drops (the unknown-keeps fold, a pure domain function).
6. One sentence in CLAUDE.md's *A Decision Reads The Index* naming the mergeability re-ask, its 3-pass bound and its one-listing cost, and the TSDoc of the new rules.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Detect the move from answers already bought, not from a new call.** `mergeabilityOwedOf` compares store against this pass's answered rows. A direct push to a base with no PR is not detected; the 24 h full read still corrects those rows. Do not add a `git` or host read to detect it.
- **No existing number list can carry this.** Neither `pendingOpenPrNumbers` (`pr-index.ts:297`) nor `reviewReaskPrNumbers` (`:372`) reads `mergeable`, and the fold skips every row not in the asked set (`pr-refresh.ts:1642`, the `stillPending.has` guard). Widening the listing alone changes nothing: the fold is the gap. The listing already carries `mergeable` for every open PR.
- **`unknown` keeps the stored word.** GitHub answers `UNKNOWN` until it finishes computing after a base move. Replacing a stored `conflicting` with `unknown` would end the conflict hold early. Keeping it only holds longer. Only a host answer of `mergeable` or `conflicting` replaces the word: the index stores the host's answer, never a verdict.
- **Bitbucket costs the same.** The listing's `mergeable` comes from `bb_fold_mergeable` (`plot-host.sh:2208`), a local `git merge-tree` after one bounded fetch. Do not touch `plot-host.sh`.
- **Not decided here, and not yours to settle** (plan Open Questions): whether 3 passes outlasts GitHub's computation, and whether sprint bases read in the same Bitbucket listing (`--limit 49`). Implement 3 as a named constant; report what you find, do not widen it.
- **Out of scope:** the `conflicting` merge refusal and the merge arm's owed hand-over belong to the next slice. Do not edit `merge.ts`, `auto-merge.ts` or `MergeRefusal`.
- **Carried rules.** The index never says no: absence of an owed row means nothing. A persisted verdict is refused (`fleet.ts`); the owed count is in-memory state, not a verdict. The pass writes through its one writer, `foldPrIndex`, and no second writer appears (`one-pr-index-writer` style tests).

### Done when

The plan's slice line is the specification. Assertions that exist because a naive implementation would pass without them:

- **`packages/domain/test/pr-index.test.ts`:** a store with PR 10 OPEN into `main` and an answer with PR 11 MERGED into `main` (stored OPEN) names `main` as moved and owes 10. A MERGED row the store already held as MERGED names no base (catches re-owing on every pass). An answer with a merge into `sprint/x` owes only rows into `sprint/x` (catches a global owe). `nextMergeabilityOwed` reaches 0 after three passes, ends at a `conflicting` answer, ends where the row is no longer OPEN, and resets to 3 on a new merge. An owed row answered `unknown` keeps stored `conflicting` and stored `mergeable`.
- **`packages/fleet/test/unit/pr-store.test.ts`:** a delta whose answer carries a new MERGED row into `main` makes the pass ask `pr-list --state open --rich` once and writes `conflicting` to the stored OPEN row into `main` whose listing reads `conflicting`. This fails before the fix: the row keeps `mergeable` and no re-ask runs. With a pending re-ask in the same pass the call count stays one. An owed row is asked on three passes and not on the fourth.

Read the written row off the store, not the listing stub, so the test fails with the fold unchanged.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. A changeset is required (shipped board behaviour changes): package `@plot-pm/board` or `plot`, description first, `bumps:` block last, then `./scripts/check-changeset-packages.sh`. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`). The slice adds no shell; if you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses growth that no removal pays for. New functions are arrows. After editing CLAUDE.md, run `./scripts/check-agents-md.sh --write`.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` on this branch's line in the plan's `## Slices` section; do not edit the plan by hand.

### Scope guard

This branch owns: `packages/domain/src/rules/pr-index.ts`, `packages/fleet/src/shared/pr-refresh.ts`, a new or existing rule file for the pass-count step and the unknown-keeps fold under `packages/domain/src/rules/`, the two test files named above, `CLAUDE.md` and its generated `AGENTS.md`, and one changeset. It does not touch `merge.ts`, `auto-merge.ts`, `slice-pr-next.ts`, `plot-host.sh` or `.github/workflows/ci.yml`. The next slice, `bug/a-conflicting-merge-refuses-by-name`, waits on this one and reads the owed set this slice adds to `PrState`, so keep that map's name and shape stable. Other branches in flight that edit `pr-refresh.ts` collide in its re-ask block; check `git fetch` and open PRs touching that file before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
