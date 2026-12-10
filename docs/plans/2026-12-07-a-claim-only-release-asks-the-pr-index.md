# A claim-only release asks the PR index

> A claim release that holds only local evidence refuses where the PR index holds an OPEN or MERGED row for the branch and the host gave no answer, or a MERGED row where the host could not say whether the branch merged, and every `--release` pins the claim ref's tip at `refs/plot/reaped/<branch>/<sha>` and deletes it with a lease on that tip.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #3909
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/a-claim-only-release-asks-the-pr-index`
- **Started:** 2026-12-07, Jan Wloka, `bug/a-claim-only-release-asks-the-pr-index-v2`
- **Started:** 2026-12-07, Jan Wloka, `bug/a-claim-release-pins-what-it-deletes`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- fleetd no longer releases a claim whose branch the PR index records as open or merged while the host cannot be asked: the release refuses and names the indexed PR, `pr-open` for an OPEN row and `merged` for a MERGED row. Every `plot-dispatch.sh --release` pins the claim ref's tip at `refs/plot/reaped/<branch>/<sha>` before it deletes the ref, deletes it with a lease on that tip, and prints the pin and its restore command, so a commit pushed after the read stops the delete and a deleted claim is recoverable by name. A failed pin, a refused lease and a missing bundle each refuse with their own line.

<!-- Board impact: none on rendering. The board's release button passes `localEvidence: 'unknown'` and is unchanged; a released claim leaves a pin ref and a `.plot/state/reaped.tsv` row. One new bundle under skills/plot/scripts/board/ gets a row in skills/plot/scripts/README.md. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07, and the line numbers below re-read at `41f5a90c2`.

- **The claim-only path skips every PR check.** `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts:567-570`, `:583-586`) licenses a release with `viaLocalEvidence` where the PR reading is unanswered or `mergedUnread` and `localEvidence` is `'claim-only'`. `gatherReadingsAndRelease` (`packages/fleet/src/shared/release-claim-reader.ts:154`) then runs the script with `--claim-only`, and `plot-dispatch.sh:1687` skips the `pr-state` and `pr-merged` block. Nothing on that path reads the PR index, so a branch whose PR the index records as OPEN or MERGED loses its claim exactly when the host cannot be asked.
- **Two callers pass claim-only evidence.** fleetd's nothing-done step (`packages/fleet/src/server/entry/registryd-main.ts:3574-3579`, fed by `claimOnlyOnLocalEvidence`, `rules/ending-action.ts:383-387`) and the repair-attempt step, `releaseEndedAttempt` (`packages/fleet/src/shared/revert-start.ts:484`), which calls `world.release(attempt.branch, true)` for a `bug/main-repair-<12 hex>` branch with no local-evidence reading of its own; `registryd-main.ts:4349` wires it to the same `releaseClaimOf`. Both go through `gatherReadingsAndRelease`, so the index refusal reaches both.
- **`mergedUnread` means the host answered the PR state.** `prReading` (`release-claim-reader.ts:93-104`) sets `mergedUnread` only after `pr-state` answered neither OPEN nor MERGED and `pr-merged` failed or answered `unknown`. On that path only the merge question is unanswered.
- **The delete is bare on every release.** `plot-dispatch.sh:1850` runs `git push -q origin --delete "$br"`: no pin under `refs/plot/reaped/`, no lease, and its stderr goes to `/dev/null`. On a failure the script prints one line for every cause, `could not delete origin/$br … Retry` (`plot-dispatch.sh:1854-1856`). `loose-delete` pins through `PinnedTips.pin` and deletes through `Trees.deleteRemoteBranch` with `--force-with-lease` (`packages/fleet/src/shared/loose-delete-command.ts:116-120`, `packages/domain/src/adapters/trees/trees-git.ts:630-637`).
- **Step 3 still refuses pushed work.** A remote commit that changes a file refuses at `plot-dispatch.sh:1782-1797`, so the ref this deletes holds only the claim commit at the time of the read. The lease closes the gap between that read and the push.
- **The manifests are cleared before the delete** (`plot-dispatch.sh:1831-1847`). After a refused lease the ref still locks the slice, so nothing hands it out twice, but the branch then holds a commit that landed after the read and no manifest names it.
- **The skill already claims an index refusal.** `skills/plot-dispatch/SKILL.md:552`, in the release table, says a release refuses `merged` where the PR index holds a settled merged row. `releaseClaim` reads no index on `main`; the row came with `0dc8c7a66`, which added the restart refusal (`dispatch-verbs.ts:213-217`).

## Design

### Approach

- **`[decision-index-before-local-evidence]` The domain reads an index reading before it accepts local evidence.** `ClaimReleaseReadings` gains `indexed: { open: number | null; merged: number | null } | null`. A new rule, `indexPrNumbers(rows, branch)` in `rules/known-pr.ts`, answers the highest PR number of an OPEN row, draft or not, and of a merged non-draft row (`isMergedRow`, `known-pr.ts:47`) whose `head` is the branch. `indexOpenHeads` and `indexMergedHeads` (`known-pr.ts:73`, `:60`) answer head names and no numbers, and `indexMergedPr` (`known-pr.ts:118`) answers only a settled branch, so neither serves. The MERGED number is read unsettled on purpose: a merged row beside an OPEN row still refuses, which is the safe direction for a refusal. Where `localEvidence` is `'claim-only'`:
  - **The host gave no answer** (the reading is not answered): an OPEN number refuses `pr-open` with `plot-dispatch: the PR index records <branch>'s pull request #<n> as OPEN, and the host could not be asked — a release deletes a ref that cannot be re-created; the next attempt asks again.` A MERGED number refuses `merged`, as the restart controller does (`dispatch-verbs.ts:213-217`), with `plot-dispatch: the PR index records <branch>'s pull request #<n> as MERGED, and the host could not be asked — a merged branch's ref is released by plot-release-refs.sh.`
  - **The host answered and could not say whether the branch merged** (`mergedUnread`): only a MERGED number refuses, `merged`, with `plot-dispatch: the host answered <branch>'s pull request <pr> but could not say whether it merged, and the PR index records pull request #<n> as MERGED.` An OPEN row does not override the host's answer.
  - **The host answered fully**: the index is not read, and the host decides as today.
- **The index never says no.** A missing, unparseable or other-version store, a failed read and a store with no row for the branch give `indexed: null` or both numbers `null`, and the release proceeds on local evidence as today. A `CLOSED` row is not read. A reused branch name with an old MERGED row refuses while the host cannot be asked, as `prState` on that branch would refuse at `dispatch-verbs.ts:575-580`.
- **The reader reads the store through the adapter, for the host's backend.** `gatherReadingsAndRelease` reads the rows once per call through `prIndexRowsOf(hostShell(context), prIndexFile({ cwd: repoRoot }))` (`packages/fleet/src/shared/walk-index.ts:24-29`), which takes the backend word from `Host.backend()`, `github` or `bitbucket`, and answers no rows where the backend or the file cannot be read. It reads the store only where `localEvidence` is `'claim-only'` and the host reading is unanswered or `mergedUnread`, so the board's button path reads nothing. It writes nothing to the store.
- **The release says which path it took.** `plot-dispatch.sh`'s `summary:` line (`:1933`) gains `via=claim-only` where the script ran with `--claim-only`, so a count of claim-only releases is a grep of fleetd's log.
- **What a person sees while the refusal holds.** The refusal keeps the claim, which is the safe direction. fleetd prints `plot-fleetd nothing-done <branch>: refused — <reason>: <sentence>` to `fleetd.err` (`registryd.ts:2181`), and the repair step prints its `repair claim … stays` warning (`revert-start.ts:485`). The line repeats on every tick while the host stays unreachable, because the desk keeps its `nothing-done` ending and `claimOnlyOnLocalEvidence` matches again; the cost is one log line per desk per tick and one store read per release attempt. The board adds no state for it: an OPEN row's PR shows as an open PR does today, and the desk on this machine holds the branch, so the branch is not `loose` (`rules/delivery-placement.ts:99`). A board reason for a held claim is out of scope.
- **`[decision-pinned-leased-delete]` The ref delete goes through the ports.** A new bundle, `board/plot-pinned-delete.mjs <branch> <sha>`, built from `packages/board/src/server/entry/pinned-delete.ts`, pins the tip through `PinnedTips.pin` and deletes `origin/<branch>` through `Trees.deleteRemoteBranch(branch, sha)`. It exits 0 on a delete, 3 where the pin did not land (nothing deleted), 4 where the lease refused because `origin/<branch>` moved (nothing deleted), and 1 for any other failed delete, and writes one stderr line per case that the script forwards.
- **The script reads the tip once and refuses a missing bundle.** `plot-dispatch.sh --release` reads the tip from `refs/remotes/origin/$br` once, right after the first fetch (`:1670`), and that is the sha step 3 counts and the lease checks. A missing bundle refuses with `plot-dispatch: board/plot-pinned-delete.mjs is missing — refusing to delete origin/$br without a pin; run pnpm build:board.` and never falls back to `git push --delete`. Each exit code gets one true line: 3 prints `could not pin <sha> — nothing was deleted`, 4 prints `origin/$br moved since the read (<old> → <new>); nothing was deleted, and the manifests are already free`, and only 1 keeps the re-fetch verification (`:1851-1858`) and its retry hint. On success the script prints `pinned at refs/plot/reaped/$br/<sha>; restore: git push origin refs/plot/reaped/$br/<sha>:refs/heads/$br`, and the `summary:` line gains `pin=<ref>`.
- **The pin's reach is one clone and one month.** The pin lives in the common git dir of the clone that ran the release, so only that machine can restore it by name, and the reap's prune removes it after 30 days (`reap.ts:330`).
- **Shell line budget.** `scripts/check-shell-lines.sh` ratchets shipped shell against the merge base. The slice offsets the added lines inside `plot-dispatch.sh` in the same change; the `--claim-only` comment at `:296-297` and the delete block at `:1849-1859` are the candidates.

### Open Questions

- [x] `[question-claim-only-frequency]` How often does the claim-only path run? Answered by the operator juror of the panel of 2026-12-07: this checkout's four `fleetd.log*` files (2026-11-25 to 2026-12-07) hold one `nothing-done` release, `bug/a-release-holds-merges-on-its-own` in `fleetd.log.2`, and `fleetd.err` holds none; the `axsy-integrationlayer` checkout's `fleetd.log` and `fleetd.err` hold none. The claim-only path ran at most once in about 12 days across both repositories. The count covers the nothing-done step only, and the repair-attempt step is not counted. The tier stays Should, and `via=claim-only` makes the next count a grep.

## Slices

### Index refusal

- `bug/a-claim-only-release-asks-the-pr-index-v2` — `releaseClaim` reads an `indexed` reading before it accepts claim-only evidence, `gatherReadingsAndRelease` reads the PR index for the host's backend through `prIndexRowsOf`, and the release summary names `via=claim-only` <!-- builds: indexPrNumbers, a rule naming a branch's OPEN and MERGED PR numbers in the index; indexed reading on ClaimReleaseReadings --> <!-- tests: tests that fail before the fix. packages/domain/test/workflows-dispatch-verbs.test.ts: an unanswered PR reading with claim-only evidence and an indexed OPEN #12 refuses pr-open with the index sentence; the same with a draft OPEN row; an unanswered reading with an indexed MERGED row refuses merged; a mergedUnread reading with claim-only and an indexed MERGED row refuses merged with the mergedUnread sentence. Guards that pass before and after: indexed null and claim-only releases viaLocalEvidence; a mergedUnread reading with an indexed OPEN row releases viaLocalEvidence; an answered host reading ignores the index. packages/domain/test/known-pr.test.ts: indexPrNumbers answers the highest OPEN number, draft included, and the highest merged non-draft number, and null for a missing branch. packages/fleet/test/unit/release-claim-reader.test.ts: with PLOT_PR_INDEX_HOME pointing at a store holding an OPEN row for the branch, a failing pr-state stub and localEvidence claim-only, the stub plot-dispatch.sh does not run and the result is 409 with the index sentence; the same with a bitbucket.json store and a Bitbucket backend; an unreadable store releases as today. test/reconcile/release-claim-only.test.mjs: a --claim-only release prints via=claim-only on its summary line --> → #3991

### Pinned delete

- `bug/a-claim-release-pins-what-it-deletes` — `plot-dispatch.sh --release` deletes the claim ref through `board/plot-pinned-delete.mjs`, which pins the tip at `refs/plot/reaped/<branch>/<sha>` and deletes with a lease, and names each failure <!-- builds: board/plot-pinned-delete.mjs, a pin-then-lease remote delete --> <!-- tests: tests that fail before the fix. test/reconcile/release-claim-only.test.mjs: a release of a claim-only ref leaves refs/plot/reaped/<branch>/<tip> and a reaped.tsv row, and prints the pin and its restore command; a commit pushed to origin/<branch> between the script's fetch and its delete (a git wrapper on PATH that pushes before forwarding the delete) keeps origin/<branch>, exits non-zero and prints the moved-tip line; a missing bundle keeps origin/<branch> and prints the missing-bundle line. packages/board/test/unit/pinned-delete.test.ts: a failed pin calls no deleteRemoteBranch and exits 3; a refused lease exits 4. Callers of --release in test/reconcile/ need the bundle built, which CI does before tests (ci.yml:231) --> → #3998

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

Amended on 2026-12-07 from the panel in `.plot/panels/2026-12-07-a-claim-only-release-asks-the-pr-index/`. The Index refusal slice was reworked after the panel of 2026-12-07: the first push of `bug/a-claim-only-release-asks-the-pr-index` (PR #3971) predates these amendments.

On 2026-12-07 the slice moved to branch `bug/a-claim-only-release-asks-the-pr-index-v2`: its first PR #3971 predated the panel's amendments and was closed unmerged, and no controller re-dispatches a slice whose PR reached review (#3978). The first branch's tip is pinned at `refs/plot/reaped/bug/a-claim-only-release-asks-the-pr-index/<sha>` on the operator's clone.

**Proposed MoSCoW tier:** Should. Both slices land alone: the index refusal changes the TypeScript decision and adds one summary word, and the pinned delete changes how the script deletes.

**Docs to update:** `skills/plot-dispatch/SKILL.md:552` states what `releaseClaim` reads from the index after the Index refusal slice, and the rows around `:553-561` name the pin and the three failure lines after the Pinned delete slice; the `plot-dispatch.sh` row and a new `board/plot-pinned-delete.mjs` row in `skills/plot/scripts/README.md`; and a paragraph in `CLAUDE.md`'s "A Decision Reads The Index" naming this consumer, which reads non-terminal OPEN rows only to refuse and never to permit, and only where the host gave no answer.

**Follows** `a-throttled-host-keeps-a-claim` (Released), whose `[question-index-on-claim-only]` filed this issue.
