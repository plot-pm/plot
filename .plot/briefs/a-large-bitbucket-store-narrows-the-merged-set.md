## Implementation brief — the-merged-set-reads-the-fresh-store (slice: A large Bitbucket store narrows the merged set)

- **Plan (canonical):** docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4102 merged
- **Branch:** `bug/a-large-bitbucket-store-narrows-the-merged-set` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code, per the plan's Status

This slice is third and last in heading order. Slice one (`bug/the-merged-set-read-names-its-window`, #4114) added `path`, `storeComplete`, `since` and `requests` to the merged-set read and the tick line. Slice two (`bug/the-merged-set-reads-the-fresh-store`, #4117) added the `store` answer to `mergedSetWindowFor`. Both are merged. This slice changes the index schema, so it is the one with a version move.

### What to build

Issue #4099 says a Bitbucket store of a repository with more than 1000 pull requests never reads `complete: true`, so `mergedSetWindowFor` answers `full` on every tick and the tick asks the plain listing each time. The plan's remedy: a store whose whole read stopped at its row limit carries `truncated: true`, and the delta licence accepts such a store once it holds at least as many MERGED rows as the plain listing asks.

- **`PrIndex`** (`packages/domain/src/entities/pr-index.ts`) gains an optional `truncated: true`, and `PR_INDEX_VERSION` moves from 9 to 10. The field is absent, never `false`, where no limit stop happened (the entity's own rule: no `.default()`, an absent field is not a value).
- **`foldPrIndex`** (`packages/domain/src/rules/pr-index.ts`) writes `truncated: true` for a `whole` answer whose walk stopped at the row limit, clears it on a `partial` fold, and keeps it across a `delta`. A `whole` fold that read every page writes no field. The fold needs the fact as an input: add it to `PrIndexUpdate` (for example `limited: boolean`, absent meaning false) and have `refreshPrs` in `packages/fleet/src/shared/pr-refresh.ts` set it.
- **`mergedSetWindowFor`** (`packages/domain/src/rules/known-pr.ts`) accepts a store with `complete: false`, `truncated: true`, a watermark and at least 50 MERGED rows as narrowable. The caller passes the 50 (`registryd-main.ts:1210` holds it as the Bitbucket `limit` for the merged call); the rule reads no constant of its own about a backend and branches on no backend word.
- **The `CLAUDE.md` paragraph** *One consumer reads a complete store plus a host delta as its merged listing* gains the bounded store. Change `CLAUDE.md` only, then run `./scripts/check-agents-md.sh --write` in the same commit; CI refuses a mirror that differs. Also mention the new `PR_INDEX_VERSION` where the file states it.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The explicit field, not a derivation.** The plan's `[question-truncated-field]` recommends `truncated` on the index. The alternative derives it from `complete: false`, a recorded `wholeAt` and at least 50 MERGED rows. That reads a store that is partial because a host state failed (`partialSaid !== null`, the Bitbucket per-state arm) as bounded. `complete: false` covers both a limit stop and a failed state, and only a stored fact tells them apart. Do not derive.

**An older reader stays correct.** A reader that does not know the field reads the store as `complete: false` and asks the host. `decodePrIndex` of a store at another version answers no store, and every consumer treats that as *ask the host*. The version move is what makes this true; a reader built before it cannot misread a `truncated` store as whole.

**The 50 is the plain listing's ask, not the store's cap.** The plain merged listing asks the newest 50 merged PRs on Bitbucket (`limit` at `registryd-main.ts:1210`). A store whose whole read ended at its limit and holds at least 50 MERGED rows covers every PR that plain listing covers, plus a delta since its watermark. With 49 MERGED rows it covers less than the listing it replaces, so it answers `full`. The test at 49 catches an off-by-one on the bound.

**Verify the premise before building on it.** The plan states that it did not read from code whether a Bitbucket whole read at its limit folds as `whole` or `partial`: *"slice one prints the value so the claim is measured."* `plot-host.sh`'s `bb_state_listing` states that a clean stop at the limit exits 0, and `answerKind` returns `partial` only when `partialSaid` is non-null, so a limit stop may already fold as `whole` with `complete: true`. Before writing code, read both seams and say which holds. If a limit stop already folds `whole`, the store is already narrowable, the premise of this slice is false, and the correct output is a report with the evidence, not a `truncated` field nothing needs. If a limit stop folds `partial`, find where the limit fact is visible (the row count against `PR_LIMIT`, 1000, `pr-refresh.ts:354`, or a signal from the host adapter) and set `limited` from there. Do not set it from a row count alone if the adapter can say it.

**The plan's open question `[question-which-cause]` recommended reading one hour of tick lines before approving this slice.** The plan is approved, so the recommendation is settled as given. If you can read a real tick line from `.plot/` logs on this machine, quote the `path` and `store=` values in the PR body; if none exists, say so.

**The licence stays terminal-only.** A bounded store supplies `pr: 'MERGED'` and never `pr: 'none'`. A branch absent from the store's MERGED rows and the carried heads reads *not merged per this read*. The hourly whole plain listing (`window.aged`) and the carried heads stay, and the aged check stays before the new acceptance, as slice two placed it.

Rules carried over from the estate: absent is not false (no `truncated: false` on disk); a missing, unparseable or other-version store means *ask the host*; read answers and exit codes, not emptiness.

### Done when

The plan's slice `tests:` comment is the specification. Each test fails before the change:

- `packages/domain/test/known-pr.test.ts`: a store with `complete: false`, `truncated: true`, a watermark and 50 MERGED rows answers `delta` (fails before: `full`). This catches a rule that never reads `truncated`.
- The same store with 49 MERGED rows answers `full`. This catches a wrong bound.
- A store with `complete: false` and no `truncated` field answers `full`. This catches the derived alternative.
- A store with `truncated: true` and no watermark answers `full`.
- A bounded store with an aged `lastWholeAt` answers `full` with `aged: true`, and a fresh bounded store still answers `store`. This catches a new acceptance placed before the aged check.
- `packages/domain/test/pr-index.test.ts`: a whole fold whose walk stopped at the row limit writes `truncated: true`; a whole fold that read every page writes no `truncated` key; a partial fold clears it; a delta keeps it; `decodePrIndex` of a version 9 store answers no store; encode then decode round-trips the field.
- `packages/fleet/test/unit/registryd-main.test.ts`: a Bitbucket tick over such a store asks one delta and no plain listing, and a branch missing from it still reads not merged with no `pr: 'none'`.
- A `pr-refresh` test that a whole read stopping at the limit sets `limited` and one that reads every page does not.

Existing store fixtures name version 9 in places: update them to the new version and nothing else in their expected text. `PrIndex` and `PrIndexUpdate` are shared types, so run `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` and fix every site. The index is read by shell consumers through `board/plot-pr-index-lookup.mjs` (`decodePrIndex`); a version move changes what they decode, so search for tests and fixtures that hold the literal `9` or `v: 9` (`git grep -n "v: 9\|PR_INDEX_VERSION"`) and the `CLAUDE.md` sentence `PR_INDEX_VERSION is 9`.

Plus: a changeset for `plot` (patch). `./scripts/check-changeset-packages.sh` accepts only `plot` or `@plot-pm/board`; write the description first, any `bumps:` block last, and no `plan:` line first. No skill text changes, so no skill version bump. Update the TSDoc of `mergedSetWindowFor`, `PrIndex` and `foldPrIndex`; TSDoc states what an export does, its parameters, its return and how it fails, and carries no decision history. Write new functions as arrows. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. If you must touch a `.sh` file, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: pay for growth in the same change, by removing shell elsewhere or writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `PrIndex` and `PR_INDEX_VERSION` in `packages/domain/src/entities/pr-index.ts`, `foldPrIndex` and `PrIndexUpdate` in `rules/pr-index.ts`, `mergedSetWindowFor` in `rules/known-pr.ts`, the `limited` input where `refreshPrs` calls the fold in `pr-refresh.ts`, the caller's argument in `mergedBranches` (`registryd-main.ts`), the `CLAUDE.md` paragraph with `AGENTS.md` regenerated, fixtures that name the version, their unit tests and one changeset.

It does not own `plot-host.sh` unless the premise check above shows the adapter must report the stop; if so, report that first, because a shell change pays in lines. It does not own the merge memo (`mergeMemoOver`), the foreign store or the scan listing, which are separate consumers with their own paragraphs. Other branches of this plan are merged, so no collision is known; `fleetd-reuses-a-not-merged-reading` (same sprint) touched `registryd-main.ts` and merged on 2026-12-10, so keep your hunks there inside `mergedBranches`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
