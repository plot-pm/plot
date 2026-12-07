## Implementation brief — a-claim-only-release-asks-the-pr-index (slice: Index refusal)

- **Plan (canonical):** `docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/a-claim-only-release-asks-the-pr-index` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Issue #3909. This is the first slice. The second slice, `bug/a-claim-release-pins-what-it-deletes` (pinned, leased delete through `board/plot-pinned-delete.mjs`), waits on nothing in this one and touches only `plot-dispatch.sh`; do not start it here.

### What to build

A claim release that rests on local evidence skips every PR check. `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts`, the two `viaLocalEvidence()` returns at `:568-569` and `:584-585`) licenses the release when the host reading is unanswered, or answered with `mergedUnread`, and `localEvidence` is `'claim-only'`. `gatherReadingsAndRelease` (`packages/fleet/src/shared/release-claim-reader.ts`) then runs the script with `--claim-only`, and `plot-dispatch.sh` skips its `pr-state` and `pr-merged` block. The only caller with claim-only evidence is fleetd's nothing-done step (`registryd-main.ts`, near `:3574`). So a branch whose PR the PR index records as OPEN or MERGED loses its claim exactly when the host cannot be asked.

The change:

1. `ClaimReleaseReadings` gains `indexed: { open: number | null; merged: number | null } | null`: the PR number of an OPEN row and of a MERGED row whose `head` is the branch.
2. Where `localEvidence` is `'claim-only'` and the host reading is unanswered or `mergedUnread`, an `indexed` reading with an OPEN or MERGED number refuses `pr-open` with this sentence: `plot-dispatch: the PR index records <branch>'s pull request #<n> as <OPEN|MERGED>, and the host could not be asked — a release deletes a ref that cannot be re-created; the next attempt asks again.` Which of OPEN and MERGED to name when both are set is your call; name the OPEN one first and say so in the TSDoc.
3. `gatherReadingsAndRelease` reads the store once per call, through `prIndexFile({ cwd: context.repoRoot }).read(backend)`, and passes the rows to the rule. Copy the read shape of `openPrHeadsOf` in `packages/fleet/src/shared/auto-dispatch.ts:49-55` (backend from the host adapter, `!store.ok || store.value === null` gives nothing). Build the two numbers with `indexOpenHeads` and `indexMergedHeads` in `packages/domain/src/rules/known-pr.ts` or a sibling helper that returns numbers rather than head sets; those two return `Set<string>` of heads, so you need the row's `number` too. Write the helper as an arrow in the domain, with TSDoc that states behaviour only.

Read the plan for the rest; it is canonical and this is orientation.

### Settled decisions — do not re-derive them

**The host decides where it answered.** The index is read only where the host gave no answer (unanswered, or `mergedUnread`). An answered host reading with `open`, `merged` or neither goes through the existing branches unchanged. Reading the index first and letting it override an answered host would make a stale row beat a live answer.

**The index never says no.** A missing, unparseable or other-version store, a store with no row for the branch, and a `CLOSED` or draft row all give `indexed: null` or `{ open: null, merged: null }`, and the release proceeds on local evidence as today. `pr: 'none'` is never supplied from the index (CLAUDE.md, *A Decision Reads The Index*). A missing row in a `complete: false` store is not proof that no PR exists.

**MERGED rows are terminal; OPEN rows are not, and that is fine here.** A stale OPEN row costs one refused release that the next attempt re-asks, never a deleted ref, so the refusal direction is safe. Do not add a head-SHA revalidation: the rows record none for this purpose and the plan does not ask for it.

**Do not re-ask the host.** The refusal exists because the host could not be asked. A second `pr-state` call from this path would be the same call that just failed.

**Read through the adapter, never `jq`.** `prIndexFile` decodes at `PR_INDEX_VERSION`; a second reader is free to drift when the version moves. The reader writes nothing to the store.

**The board's release button is unchanged.** It passes `localEvidence: 'unknown'`, so it never reaches the claim-only arm. Do not touch it, and do not change the caller in `registryd-main.ts`.

**The shell stays as it is in this slice.** `plot-dispatch.sh` is the second slice's file. If you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses growth against the merge base. Nothing here should need it.

### Done when

The plan's slice line is the specification. Tests, each failing before the fix:

- `packages/domain/test/workflows-dispatch-verbs.test.ts`: an unanswered PR reading, claim-only evidence and an indexed OPEN #12 refuses `pr-open` with the index sentence. The same with an indexed MERGED row. A `mergedUnread` reading with claim-only and an indexed OPEN row refuses.
- Guards that pass before and after, and exist because a naive "index wins" implementation breaks them: `indexed: null` and claim-only releases `viaLocalEvidence`; an answered host reading ignores the index; `{ open: null, merged: null }` releases as local evidence.
- `packages/fleet/test/unit/release-claim-reader.test.ts`: with `PLOT_PR_INDEX_HOME` pointing at a store holding an OPEN row for the branch, a failing `pr-state` stub and `localEvidence` claim-only, the stub `plot-dispatch.sh` does not run and the result is 409 with the index sentence. Add one case with a store that holds only a `CLOSED` row for the branch: the script runs.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e` locally. Add a changeset (`plot` or `@plot-pm/board`) with the description first and the `bumps:` block last (`plan: docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md` inside it); do not edit versions by hand. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`). Update the release-refusal paragraph in `skills/plot-dispatch/SKILL.md` (near `:561`) to name the index refusal; leave the pin sentence to the second slice.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (never `gh pr create`); it records `→ #<number>` in the plan. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/workflows/dispatch-verbs.ts`, a helper beside `rules/known-pr.ts`, `packages/fleet/src/shared/release-claim-reader.ts`, their tests and the `skills/plot-dispatch/SKILL.md` paragraph. `plot-dispatch.sh`, `board/plot-pinned-delete.mjs` and `loose-delete-command.ts` belong to the second slice or stay as they are. Other branches in flight were not checked at brief time; run `/plot-pulse` for collisions before editing `release-claim-reader.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
