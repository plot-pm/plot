## Implementation brief — a-merged-slice-reads-the-store-first (wave 2: Stale age)

- **Plan (canonical):** docs/plans/2026-11-28-a-merged-slice-reads-the-store-first.md on main
- **Approved:** 2026-11-28, jwloka, plan-PR #3772 merged
- **Branch:** `bug/a-stale-slice-reading-names-its-age` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** `Review: pr` — the Plot review app reviews the PR; fleetd merges it when checks pass.

This branch waited on `bug/a-merged-slice-reads-the-store-first`. That slice merged as #3773 (`ef38e27e5`), so the store reads this slice builds on are on `main`.

### What to build

Issue #3769: after a board restart, while `bb` refused requests, the walk read slices as `unknown` and the card's `progress.work` fell from `2 of 4` to `1 of 4` for up to an hour. Wave 1 fixed the cause: a settled merge now reads `MERGED` from the PR index (`indexSettledMergedTips`, `rules/known-pr.ts`) and from the foreign store (`foreignStoreMerged`, `rules/foreign-pr-store.ts`) with no host call. This wave makes the remaining staleness visible and proves it cannot reopen a wave:

- **`readingAge`, a domain property of a branch row.** A branch row whose `pr` reading came from a store, while the host could not refresh it, carries the time that answer was read. A row whose answer is fresh carries none. The board branch row shows `as of <time>` from that property and decides nothing in `.tsx` (`CLAUDE.md` › "Every rendered state is a domain property").
- **A throttled `unknown` never reopens a settled wave.** A wave settled by a stored merge stays eligible while `hostReach` is `throttled`, `secondary` or `failed`. `branchState` (`packages/domain/src/rules/branch-state.ts:410`) answers `unknown` for those reaches only where no merge evidence exists (`:317-320`, `:369-373`); the store-read `pr: 'MERGED'` must win first (`:365`). Pin this with a test rather than assume it — wave 1 changed which branches reach that line.

Where the age comes from (plan's `[question-age-source]`, recommended answer): the foreign store row's `at` for a stored foreign answer (`ForeignPrIndexRow.at`, `entities/foreign-pr-index.ts`), and the last pulse's time for a listing answer. A same-repo index row has no `at`; `PrIndexRow` carries `updatedAt` and `mergedAt` (`entities/pr-index.ts:62,83`), both optional. Pick the field that is the READ time of the answer, not the PR's own time, and say in the PR which one you used and why. A merged PR's `mergedAt` is when it merged, not when this machine last asked.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **The age is a property, not a render decision.** Rejected: computing `as of` in `rows.tsx` or `marks.tsx`. A view state that cannot be asserted without a browser is a domain property not yet extracted. The unit tests assert the property; one browser test proves the text shows.
- **Absent is not zero.** A fresh answer carries NO `readingAge`, not `0`. An unparseable or missing read time carries none either, so the row shows nothing rather than a wrong age.
- **The age appears only where a stored answer stands in for a refresh that failed.** A stored `MERGED` read while the host answers fine is not stale. Gate on `hostReach` (`HostReach` in `branch-state.ts`), the walk's own word for whether the host answered.
- **Do not persist the age or a verdict.** `fleet.ts` refuses a persisted verdict. The age is derived per walk from the stored row's read time and the clock.
- **The index never says no.** Nothing in this slice makes a store row answer `none` or `not-merged`; a stale answer is still only ever `MERGED`.
- **Name collision to resolve first.** `readingAge` already exists as an export in `packages/domain/src/entities/identity.ts:102` (`readingAge(sample: Reading<T>, now)`), and `rules/default-branch.ts:324` uses it. The plan names the new property `readingAge` on the branch row. A row property and an exported function can share a name, but read `identity.ts` first and reuse that function for the arithmetic instead of writing a second one.
- **Vocabulary.** A branch row belongs to a Slice; do not add the word `Wave` to new code where `Slice` is meant (`CLAUDE.md` › "The Domain Package").

Carried over from related work: read the exit code, not the emptiness; absent is not false; arrow functions for everything you write; factual TSDoc, no narrated history; no `spawn`/`execFile` outside `adapters/`.

### Done when

The plan's slice `tests:` list is the specification:

- a branch read from the store while the host fails carries its read time as `readingAge` — catches an implementation that sets the age only on the foreign path;
- a fresh answer carries none — catches `readingAge: 0` and an age shown on every merged row;
- a throttled host leaves a wave settled by a stored merge eligible — catches `unknown` winning over the store's `MERGED`; assert the wave's eligibility, not only the branch state;
- one browser test shows `as of <time>` on the branch row — the one test that sees the text; make the stored read time fixed so the expected string is exact.

Plus: add a changeset (description first, `bumps:` block last, `plan:` line inside the block). Do not commit a rebuilt `board-server.mjs`; run `pnpm build:board` only to test. Board impact: the plan's board-impact comment names the branch row; check `packages/board/src/app/lib/agent-rows/marks.tsx` and `rows.tsx`.

Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base: if you touch a `.sh` file, remove shell elsewhere or write the rule in the domain. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When it exists, append `→ #<number>` to this branch's line in the plan's `## Slices`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the branch-row reading and its age (`packages/domain/src/workflows/plan-walk-branches.ts`, `plan-walk-assembly.ts`, `rules/branch-state.ts` and a new rule beside it for the age), the branch-row display (`packages/board/src/app/lib/agent-rows/marks.tsx`, `rows.tsx`), their tests, and a changeset.

Wave 1 owns the store reads and is merged: do not change `indexSettledMergedTips`, `foreignStoreMerged`, `foldForeignPrs` or `foreign-prs.json`'s shape. If the age needs a read time the stores do not hold for a same-repo row, report it rather than bumping `PR_INDEX_VERSION` inside this slice. Re-check `git log origin/main -- packages/domain/src/workflows/plan-walk-branches.ts` before you start; other briefs on main touch merged-slice handling (`a-merged-slice-leaves-the-queue`, `merged-slices-update-the-comment`), so rebase on a collision.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
