# Correctness juror

Position: amend

## 1. Stated cause against current main

Read on the worktree at `41f5a90c2` (origin/main tip 2026-12-07 14:48). Most citations hold.

`releaseClaim` licenses `viaLocalEvidence` on an unanswered reading (`packages/domain/src/workflows/dispatch-verbs.ts:567-570`) and on `mergedUnread` (`:583-586`), and reads no index. `gatherReadingsAndRelease` passes `claimOnly` to the script (`packages/fleet/src/shared/release-claim-reader.ts:154`). `plot-dispatch.sh:1687-1716` skips `pr-state` and `pr-merged` under `--claim-only`. `plot-dispatch.sh:1850` runs a bare `git push -q origin --delete "$br"` with no pin and no lease. `Trees.deleteRemoteBranch` uses `--force-with-lease=refs/heads/<branch>:<tip>` (`packages/domain/src/adapters/trees/trees-git.ts:630-637`) and `deleteLooseBranch` pins first (`packages/fleet/src/shared/loose-delete-command.ts:113-120`). Step 3 refuses file-changing remote commits (`plot-dispatch.sh:1782-1797`). All confirmed.

One claim is false: "The only caller with claim-only evidence is fleetd's nothing-done step." A second caller exists. `releaseEndedAttempt` in `packages/fleet/src/shared/revert-start.ts:484` calls `world.release(attempt.branch, true)` for a `bug/main-repair-<12 hex>` branch, and `registryd-main.ts:4349` wires it to the same `releaseClaimOf`. That caller passes `true` unconditionally, without its own local-evidence reading, and relies on step 3 to refuse work. The index refusal does reach it, because both go through `gatherReadingsAndRelease`. The plan must still name it, and the Open Question about frequency must count both callers.

A smaller inaccuracy: `indexOpenHeads` and `indexMergedHeads` (`packages/domain/src/rules/known-pr.ts:60`, `:73`) return sets of head names, not PR numbers. The `indexed: {open: number, merged: number}` reading needs a row lookup that the plan does not name.

## 2. Each slice against its claim and its tests

Slice 1 (index refusal), unanswered host: correct. An OPEN or MERGED row refuses, and a missing, unparseable or other-version store gives `null` and keeps today's behaviour. The index then only adds refusals, so "the index never says no" holds. Reading an OPEN row (non-terminal) to refuse is safe because a refusal is reversible: the next attempt asks the host again.

Slice 1, `mergedUnread` host: partly wrong. `mergedUnread` means the host DID answer `prState`, and the answer was CLOSED or no PR (`release-claim-reader.ts:94-104`). The question left open is only "did it ever merge". A MERGED row answers exactly that question, and refusing on it is correct. An OPEN row contradicts a fresh host answer about the same branch. The plan states "A host answer, where there is one, decides as today: the index is read only where the host gave no answer", and its own test "a mergedUnread reading with claim-only and an indexed OPEN row refuses" breaks that sentence. The plan must pick one: in the `mergedUnread` case, read only MERGED rows, or read an OPEN row only where its number differs from the number the host answered. Either keeps the safe direction. As written, a stale OPEN row in the store overrides the host until the PR pass rewrites the row.

Slice 1, draft rows: the prose contradicts the cited function. "A CLOSED or draft row is not read" conflicts with `indexOpenHeads`, which has no draft filter and returns draft OPEN rows too. The host side refuses a draft PR today: `prState` answers OPEN for a draft, and `open || merged` refuses at `dispatch-verbs.ts:575-580`. So the index must read a draft OPEN row as OPEN, or the claim-only path stays weaker than the host path. The plan must delete "or draft" for OPEN rows. `isMergedRow` already excludes draft MERGED rows, and that part is right.

Slice 1, connector word: `PrIndexStore.read(connector)` needs the backend word (`packages/domain/src/adapters/pr-index/pr-index-file.ts:105`). The plan says "reads `prIndexFile()` once per call" and names no source for the word. A wrong word reads a missing file, answers `null`, and turns the fix into a silent no-op on that backend. The plan must name the source (the host adapter's backend, as `walk-index.ts` uses) and add a Bitbucket-word test case. A `failed` read (no common dir) must give `null`, and the plan must state that too.

Slice 1, branch reuse: a branch name with an old MERGED row and a new claim refuses forever while the host is unreachable. That is consistent with the host path: `prState` on a reused branch answers the old MERGED PR and refuses at `:575-580` too. So no new wrong answer, but the plan should state it.

Slice 1 tests: each named failing-first case fails before the fix (the domain ignores `indexed`, and the reader runs the stub script) and passes after. The guards are right. A test is missing for the `mergedUnread` plus OPEN-row case that matches whichever rule the plan picks, and for a draft OPEN row.

Slice 2 (pinned delete): the mechanism is correct. A pin through `PinnedTips.pin` before `deleteRemoteBranch(branch, sha)` makes a wrong delete recoverable by name, and the lease refuses a tip that moved after the read. Both failing-first tests in `test/reconcile/release-claim-only.test.mjs` fail on today's bare delete and pass after. The PATH wrapper reaches the bundle's `git push`, because `runProcess('git', …)` resolves through PATH. `pinned-delete.test.ts` covers "no pin, no delete".

Slice 2, which sha: the script fetches twice. It fetches at the top (`:1666`), and again after a failed push (`:1852`). The plan says "resolves the tip from `refs/remotes/origin/$br` after its fresh fetch". The plan must say the sha is read once, right after the first fetch, and that this same sha is the one step 3 counted. A sha read later, or after a re-fetch, makes the lease check the wrong commit.

## 3. What the change can destroy or hide

Slice 2 makes every `--release` safer. Callers are the board button, `plot-ask.mjs release-claim`, the dispatch command's record release, fleetd's nothing-done step and the repair-attempt step. Each delete becomes pinned and leased, and none loses a refusal.

The manifests are cleared before the delete (`:1832-1843`). On a lease rejection the ref stays and the manifests are already free. The existing comment accepts that order, because the ref still locks the slice. But a lease rejection means a commit landed after the read, often from a live writer whose manifest assignment this release has just cleared. That is the destructive part. The plan must name it, and it must say whether the bundle's lease failure is refused by name rather than folded into today's generic retry path.

Slice 1 hides nothing: it only adds refusals, and each one is reversible.

## 4. What a person or the fleet sees

The refusal sentence reads "the host could not be asked". In the `mergedUnread` case that is false, because the host answered `prState`. The sentence needs a second form, for example "the host answered no open pull request but could not say whether <branch> merged, and the PR index records #<n> as MERGED".

After a lease rejection, today's message at `:1854-1858` says "could not delete origin/$br … Retry". The plan keeps that verification unchanged, so a moved tip prints a retry hint instead of naming the moved tip. The bundle must report pin failure and lease rejection apart (separate exit codes, or a stderr sentence the script forwards), and the script must print "origin/$br moved since the read (<old> → <new>); nothing was deleted". A pin failure must likewise print "could not pin", not "could not delete".

fleetd's nothing-done line and the repair step's warn line carry `result.detail`, so the new sentence reaches the log. Nothing else changes in what a person sees.

## 5. What the plan must add before its slices land

- Name the second claim-only caller (`revert-start.ts:484`) in Motivation and in the frequency question.
- Decide the `mergedUnread` rule (MERGED rows only, or OPEN only with a different number), and align the sentence "the index is read only where the host gave no answer" and the test list with that rule.
- Delete "or draft" for OPEN rows. A draft OPEN row refuses, as the host path does. Add that test.
- Name the connector word the reader passes to `prIndexFile().read`, state that a `failed` read gives `null`, and add a Bitbucket-store test.
- Name the row lookup that turns a head into a PR number, since the cited helpers return heads only.
- Fix the refusal sentence for the `mergedUnread` case.
- In slice 2, pin the sha once after the first fetch, and have the bundle report pin failure and lease rejection by name. The script must print a moved-tip sentence and not a bare retry hint.
- Add a paragraph to CLAUDE.md's "A Decision Reads The Index" naming this consumer. It reads OPEN rows (non-terminal) to refuse and never to permit, and the section asks that each such consumer have its own paragraph.
