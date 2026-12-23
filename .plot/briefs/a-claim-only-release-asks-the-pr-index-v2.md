## Implementation brief — a-claim-only-release-asks-the-pr-index (slice: Index refusal)

- **Plan (canonical):** `docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/a-claim-only-release-asks-the-pr-index-v2` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Issue #3909. This is the first slice. The second slice, `bug/a-claim-release-pins-what-it-deletes` (pinned, leased delete through `board/plot-pinned-delete.mjs`), waits on nothing in this one and owns `plot-dispatch.sh`'s delete block; do not start it here.

**This branch replaces `bug/a-claim-only-release-asks-the-pr-index`.** Its PR #3971 predates the panel's amendments of 2026-12-07 and was closed unmerged; the old tip is pinned at `refs/plot/reaped/bug/a-claim-only-release-asks-the-pr-index/<sha>` on the operator's clone. Do not cherry-pick from it or from the earlier brief: the earlier brief's `{open, merged}` refusal rule, its "name the OPEN one first" choice and its "shell stays as it is" guard are superseded by the plan text below.

### What to build

A claim release that rests on local evidence skips every PR check. `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts`, the `viaLocalEvidence` returns near `:567-570` and `:583-586`) licenses the release when the PR reading is unanswered or `mergedUnread` and `localEvidence` is `'claim-only'`. `gatherReadingsAndRelease` (`packages/fleet/src/shared/release-claim-reader.ts`) then runs the script with `--claim-only`, and `plot-dispatch.sh` skips its `pr-state` and `pr-merged` block. Two callers pass claim-only evidence: fleetd's nothing-done step (`registryd-main.ts`, near `:3574`) and the repair-attempt step `releaseEndedAttempt` (`revert-start.ts`, near `:484`); both go through `gatherReadingsAndRelease`, so one change reaches both. A branch whose PR the PR index records as OPEN or MERGED loses its claim exactly when the host cannot be asked.

The change:

1. `ClaimReleaseReadings` gains `indexed: { open: number | null; merged: number | null } | null`.
2. A new arrow rule `indexPrNumbers(rows, branch)` in `packages/domain/src/rules/known-pr.ts` answers the highest PR number of an OPEN row (draft or not) and of a merged non-draft row (`isMergedRow`) whose `head` is the branch. TSDoc states behaviour only.
3. In `releaseClaim`, where `localEvidence` is `'claim-only'`:
   - **PR reading unanswered:** an OPEN number refuses `pr-open` with `plot-dispatch: the PR index records <branch>'s pull request #<n> as OPEN, and the host could not be asked — a release deletes a ref that cannot be re-created; the next attempt asks again.` A MERGED number refuses `merged` with `plot-dispatch: the PR index records <branch>'s pull request #<n> as MERGED, and the host could not be asked — a merged branch's ref is released by plot-release-refs.sh.` OPEN wins where both are set.
   - **`mergedUnread`:** only a MERGED number refuses, `merged`, with `plot-dispatch: the host answered <branch>'s pull request <pr> but could not say whether it merged, and the PR index records pull request #<n> as MERGED.` An OPEN row does not override the host's answer.
   - **Answered host reading:** the index is not read; the existing branches decide unchanged.
4. `gatherReadingsAndRelease` reads the rows once per call through `prIndexRowsOf(hostShell(context), prIndexFile({ cwd: repoRoot }))` (`packages/fleet/src/shared/walk-index.ts:24-29`), which takes the backend word from `Host.backend()` (`github` or `bitbucket`) and answers no rows where the backend or file cannot be read. It reads only where `localEvidence` is `'claim-only'` and the host reading is unanswered or `mergedUnread`, so the board's button path (`localEvidence: 'unknown'`) reads nothing. It writes nothing to the store.
5. `plot-dispatch.sh`'s `summary:` line (near `:1933`) gains `via=claim-only` where the script ran with `--claim-only`. This is the only shell change in this slice. `scripts/check-shell-lines.sh` refuses growth against the merge base, so pay for the added lines in the same change (the `--claim-only` comment near `:296-297` is the plan's named candidate). Do not touch the delete block near `:1849-1859`: it belongs to the second slice.

Read the plan for the rest; it is canonical and this is orientation.

### Settled decisions — do not re-derive them

**The host decides where it answered.** Reading the index first and letting it override an answered host reading would make a stale row beat a live answer. An OPEN row beside a `mergedUnread` host answer does not refuse, because the host already said what the PR state is.

**The index never says no.** A missing, unparseable or other-version store, a failed read, a store with no row for the branch, and a `CLOSED` row all give `indexed: null` or both numbers `null`, and the release proceeds on local evidence as today. `pr: 'none'` is never supplied from the index (CLAUDE.md, *A Decision Reads The Index*): a missing row in a `complete: false` store is not proof that no PR exists.

**The MERGED number is read unsettled on purpose.** `indexOpenHeads` and `indexMergedHeads` (`known-pr.ts:73`, `:60`) answer head names and no numbers, and `indexMergedPr` (`known-pr.ts:118`) answers only a settled branch, so none serves. A merged row beside an OPEN row still refuses: the safe direction for a refusal. A reused branch name with an old MERGED row refuses while the host cannot be asked, the way `prState` on that branch refuses at `dispatch-verbs.ts:575-580`.

**OPEN rows are not terminal, and that is fine here.** A stale OPEN row costs one refused release that the next attempt re-asks, never a deleted ref. Add no head-SHA revalidation; the rows record none for this purpose. This consumer reads non-terminal OPEN rows only to refuse, never to permit, and only where the host gave no answer.

**Do not re-ask the host.** The refusal exists because the host could not be asked; a second `pr-state` call from this path is the call that just failed.

**Read through the adapter, never `jq`.** `prIndexFile` decodes at `PR_INDEX_VERSION`; a second reader is free to drift when the version moves.

**Do not touch the board's release button or the callers in `registryd-main.ts` and `revert-start.ts`.** The repair-attempt step has no local-evidence reading of its own and reaches the refusal through `gatherReadingsAndRelease`; its `repair claim … stays` warning is existing behaviour.

**A refusal repeats each tick while the host is unreachable.** The desk keeps its `nothing-done` ending and `claimOnlyOnLocalEvidence` matches again: one log line per desk per tick and one store read per attempt. The board adds no state; a board reason for a held claim is out of scope.

### Done when

The plan's slice line is the specification. Tests, each failing before the fix:

- `packages/domain/test/workflows-dispatch-verbs.test.ts`: an unanswered PR reading with claim-only evidence and an indexed OPEN #12 refuses `pr-open` with the index sentence; the same with a draft OPEN row; an unanswered reading with an indexed MERGED row refuses `merged`; a `mergedUnread` reading with claim-only and an indexed MERGED row refuses `merged` with the `mergedUnread` sentence.
- Guards that pass before and after, and exist because a naive "index wins" implementation breaks them: `indexed: null` with claim-only releases `viaLocalEvidence`; a `mergedUnread` reading with an indexed OPEN row releases `viaLocalEvidence`; an answered host reading ignores the index.
- `packages/domain/test/known-pr.test.ts`: `indexPrNumbers` answers the highest OPEN number (draft included), the highest merged non-draft number, and `null` for a missing branch.
- `packages/fleet/test/unit/release-claim-reader.test.ts`: with `PLOT_PR_INDEX_HOME` pointing at a store holding an OPEN row for the branch, a failing `pr-state` stub and `localEvidence` claim-only, the stub `plot-dispatch.sh` does not run and the result is 409 with the index sentence; the same with a `bitbucket.json` store and a Bitbucket backend; an unreadable store releases as today.
- `test/reconcile/release-claim-only.test.mjs`: a `--claim-only` release prints `via=claim-only` on its `summary:` line.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: the one `via=claim-only` addition is paid for in the same change by removing shell elsewhere in the file, and the gate counts commands, not lines, so joining statements with `;` or `&&` is not a payment. Add a changeset (`plot` or `@plot-pm/board`) with the description first and the `bumps:` block last, `plan: docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md` inside it; do not edit versions by hand. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`). Docs: update the release table row at `skills/plot-dispatch/SKILL.md:552` to say what `releaseClaim` reads from the index, and add the paragraph to `CLAUDE.md`'s "A Decision Reads The Index" naming this consumer (non-terminal OPEN rows read only to refuse, never to permit, and only where the host gave no answer); regenerate the mirror with `./scripts/check-agents-md.sh --write`. Leave the pin sentences and the `board/plot-pinned-delete.mjs` row to the second slice.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (never `gh pr create`); it records `→ #<number>` in the plan. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/workflows/dispatch-verbs.ts`, `packages/domain/src/rules/known-pr.ts`, `packages/fleet/src/shared/release-claim-reader.ts`, the `summary:` line of `skills/plot/scripts/plot-dispatch.sh`, their tests, `skills/plot-dispatch/SKILL.md:552` and the `CLAUDE.md` paragraph. The delete block of `plot-dispatch.sh`, `board/plot-pinned-delete.mjs` and `loose-delete-command.ts` belong to the second slice or stay as they are. Both slices edit `plot-dispatch.sh` and `skills/plot-dispatch/SKILL.md`; they land in heading order, so this slice merges first. Other branches in flight were not checked at brief time; run `/plot-pulse` for collisions before editing `release-claim-reader.ts`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
