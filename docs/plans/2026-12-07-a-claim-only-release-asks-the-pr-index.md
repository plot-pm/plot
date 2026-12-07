# A claim-only release asks the PR index

> A claim release that holds only local evidence refuses where the PR index holds an OPEN or MERGED row for the branch, and every `--release` pins the claim ref's tip at `refs/plot/reaped/<branch>/<sha>` and deletes it with a lease on that tip.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #3909
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-claim-only-release-asks-the-pr-index`

## Changelog

- fleetd's nothing-done step no longer releases a claim whose branch the PR index records as open or merged while the host cannot be asked: the release refuses `pr-open` and names the indexed PR. Every `plot-dispatch.sh --release` pins the claim ref's tip at `refs/plot/reaped/<branch>/<sha>` before it deletes the ref, and deletes it with a lease on that tip, so a commit pushed after the read stops the delete and a deleted claim is recoverable by name.

<!-- Board impact: none on rendering. The board's release button passes `localEvidence: 'unknown'` and is unchanged; a released claim leaves a pin ref and a `.plot/state/reaped.tsv` row. One new bundle under skills/plot/scripts/board/ gets a row in skills/plot/scripts/README.md. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07.

- **The claim-only path skips every PR check.** `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts:567-570`, `:583-586`) licenses a release with `viaLocalEvidence` where the PR reading is unanswered or `mergedUnread` and `localEvidence` is `'claim-only'`. `gatherReadingsAndRelease` (`packages/fleet/src/shared/release-claim-reader.ts:154`) then runs the script with `--claim-only`, and `plot-dispatch.sh:1687` skips the `pr-state` and `pr-merged` block (`:1687-1716`). The only caller with claim-only evidence is fleetd's nothing-done step (`packages/fleet/src/server/entry/registryd-main.ts:3574-3579`). Nothing on that path reads the PR index, so a branch whose PR the index records as OPEN or MERGED loses its claim exactly when the host cannot be asked.
- **The delete is bare on every release.** `plot-dispatch.sh:1850` runs `git push -q origin --delete "$br"`: no pin under `refs/plot/reaped/`, no lease. This holds for every `--release`, not only the claim-only one. `loose-delete` pins through `PinnedTips.pin` and deletes through `Trees.deleteRemoteBranch` with `--force-with-lease` (`packages/fleet/src/shared/loose-delete-command.ts:116-120`, `packages/domain/src/adapters/trees/trees-git.ts:634`).
- **Step 3 still refuses pushed work.** A remote commit that changes a file refuses at `plot-dispatch.sh:1782-1797`, so the ref this deletes holds only the claim commit at the time of the read. The lease closes the gap between that read and the push.

## Design

### Approach

- **`[decision-index-before-local-evidence]` The domain reads an index reading before it accepts local evidence.** `ClaimReleaseReadings` gains `indexed: { open: number | null; merged: number | null } | null`: the PR number of an OPEN row and of a MERGED row whose `head` is the branch, from `indexOpenHeads` and `indexMergedHeads` (`rules/known-pr.ts:60`, `:73`) over the decoded store. Where `localEvidence` is `'claim-only'` and the host reading is unanswered or `mergedUnread`, an `indexed` reading with an OPEN or MERGED number refuses `pr-open` with the sentence `plot-dispatch: the PR index records <branch>'s pull request #<n> as <OPEN|MERGED>, and the host could not be asked — a release deletes a ref that cannot be re-created; the next attempt asks again.` A host answer, where there is one, decides as today: the index is read only where the host gave no answer.
- **The index never says no.** A missing, unparseable or other-version store, and a store with no row for the branch, give `indexed: null` or both numbers `null`, and the release proceeds on local evidence as today. A `CLOSED` or draft row is not read.
- **The reader reads the store through the adapter.** `gatherReadingsAndRelease` reads `prIndexFile()` (`@plot-pm/domain/adapters`) once per call and passes the rows to the rule. It writes nothing to the store.
- **`[decision-pinned-leased-delete]` The ref delete goes through the ports.** A new bundle, `board/plot-pinned-delete.mjs <branch> <sha>`, built from `packages/board/src/server/entry/pinned-delete.ts`, pins the tip through `PinnedTips.pin` and deletes `origin/<branch>` through `Trees.deleteRemoteBranch(branch, sha)`. A pin that does not land deletes nothing and exits 1. `plot-dispatch.sh --release` resolves the tip from `refs/remotes/origin/$br` after its fresh fetch and calls the bundle in place of `git push --delete`. The existing verification after a failed push (re-fetch, then ask whether the ref still exists) stays.
- **Shell line budget.** `scripts/check-shell-lines.sh` ratchets shipped shell against the merge base. The slice offsets the added lines inside `plot-dispatch.sh` in the same change; the `--claim-only` comment at `:296-297` and the delete block at `:1849-1859` are the candidates.

### Open Questions

- [ ] `[question-claim-only-frequency]` How often does the claim-only path run? fleetd's `nothing-done` line does not say whether a release went through local evidence, so the four `fleetd.log*` files of this checkout cannot answer it. The tier stays Should until a count exists.

## Slices

### Index refusal

- `bug/a-claim-only-release-asks-the-pr-index` — `releaseClaim` reads an `indexed` reading before it accepts claim-only evidence, and `gatherReadingsAndRelease` reads the PR index through `prIndexFile()` <!-- builds: indexed reading on ClaimReleaseReadings --> <!-- tests: tests that fail before the fix. packages/domain/test/workflows-dispatch-verbs.test.ts: an unanswered PR reading with claim-only evidence and an indexed OPEN #12 refuses pr-open with the index sentence; the same with an indexed MERGED row; a mergedUnread reading with claim-only and an indexed OPEN row refuses. Guards that pass before and after: indexed null and claim-only releases viaLocalEvidence; an answered host reading ignores the index. packages/fleet/test/unit/release-claim-reader.test.ts: with PLOT_PR_INDEX_HOME pointing at a store holding an OPEN row for the branch, a failing pr-state stub and localEvidence claim-only, the stub plot-dispatch.sh does not run and the result is 409 with the index sentence -->

### Pinned delete

- `bug/a-claim-release-pins-what-it-deletes` — `plot-dispatch.sh --release` deletes the claim ref through `board/plot-pinned-delete.mjs`, which pins the tip at `refs/plot/reaped/<branch>/<sha>` and deletes with a lease <!-- builds: board/plot-pinned-delete.mjs, a pin-then-lease remote delete --> <!-- tests: tests that fail before the fix. test/reconcile/release-claim-only.test.mjs: a release of a claim-only ref leaves refs/plot/reaped/<branch>/<tip> and a reaped.tsv row; a commit pushed to origin/<branch> between the script's fetch and its delete (a git wrapper on PATH that pushes before forwarding the delete) keeps origin/<branch> and exits 1. packages/board/test/unit/pinned-delete.test.ts: a failed pin calls no deleteRemoteBranch and exits 1 -->

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. Both slices land alone: the index refusal changes only the TypeScript decision, and the pinned delete changes only how the script deletes.

**Docs to update:** `skills/plot-dispatch/SKILL.md` around `:561` (the release refusals and the pin), the `plot-dispatch.sh` row and a new `board/plot-pinned-delete.mjs` row in `skills/plot/scripts/README.md`, and the "Answers, never verdicts" neighbourhood of `CLAUDE.md`'s "A Decision Reads The Index" only if the reviewer asks for a paragraph naming this consumer.

**Follows** `a-throttled-host-keeps-a-claim` (Released), whose `[question-index-on-claim-only]` filed this issue.
