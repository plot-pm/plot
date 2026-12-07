# Operator juror

Position: amend

## 1. Stated cause against current main

The cause matches the code at `41f5a90c2`. `releaseClaim` returns `viaLocalEvidence()` for an unanswered PR reading at `packages/domain/src/workflows/dispatch-verbs.ts:567-570` and for `mergedUnread` at `:583-586`, with no index read anywhere in the function.

`gatherReadingsAndRelease` passes `claimOnly: outcome.detail.viaLocalEvidence === true` to the script (`packages/fleet/src/shared/release-claim-reader.ts:154`), and `plot-dispatch.sh:1687` wraps the `pr-state`/`pr-merged` block in `if [ -z "$claim_only" ]`.

The only caller with claim-only evidence is `releaseClaimOf` (`packages/fleet/src/server/entry/registryd-main.ts:3574-3579`), fed by `claimOnlyOnLocalEvidence` (`packages/domain/src/rules/ending-action.ts:383-387`), which requires `prOpen === 'unanswerable'`.

The delete is bare: `plot-dispatch.sh:1850` runs `git push -q origin --delete "$br"` with no pin and no lease. `loose-delete` pins then leases at `packages/fleet/src/shared/loose-delete-command.ts:116-120` and `trees-git.ts:634`.

One citation is loose: `indexOpenHeads` and `indexMergedHeads` (`rules/known-pr.ts:60`, `:73`) return sets of head names and no PR numbers. The `indexed: { open: number | null; merged: number | null }` reading needs a number lookup, which exists only for settled merged rows (`indexMergedPr`, `known-pr.ts:118`) and not for open rows.

## 2. Slices and their failing-first tests

Slice 1 fixes what it claims. The domain test fails before the fix because `releaseClaim` ignores an unknown `indexed` field and answers `viaLocalEvidence`. The reader test fails before the fix because the stub `plot-dispatch.sh` runs and the result is 200, not 409.

Slice 1 reads a MERGED row through `indexMergedHeads` (not settled), so a merged row beside an OPEN row still refuses. For a refusal that is the safe direction. The plan should say that this choice is deliberate, because the restart controller reads `indexSettledMergedHeads` for the same question.

Slice 2 fixes the bare delete. `pinned-delete.test.ts` fails before the fix because the entry does not exist. The lease test in `release-claim-only.test.mjs` holds the property that matters: a push after the fetch keeps `origin/<branch>`.

Slice 2's lease test asserts only "keeps origin/<branch> and exits 1". It does not assert the sentence, and on main that sentence is wrong for this case (see 4).

## 3. What the change can destroy or hide

Slice 1 destroys nothing. It can only keep a claim longer: a stale OPEN row holds a claim until the host answers again. The cost is a held slice, not lost work, and the next tick asks again.

Slice 1 reads a non-terminal OPEN row. CLAUDE.md "A Decision Reads The Index" says "Only a terminal answer is read from the index" and "another consumer needs its own paragraph here". The plan makes that paragraph optional ("only if the reviewer asks"). The paragraph must be added: this consumer reads OPEN rows to refuse, and the paragraph must say why that direction is safe.

Slice 2 makes every `--release` recoverable by pinning before the delete. The pin lives in the common git dir of the clone that ran the release, so only that machine can restore it. For fleetd on a shared machine that is acceptable, but the output must say where the pin is.

The manifests are cleared before the delete (`plot-dispatch.sh:1835-1845`). After a lease refusal the branch has new work and no manifest names it. That ordering exists on main and stays safe (the ref still locks the slice), but the refusal sentence must name it.

## 4. What a person and the fleet see

A slice-1 refusal reaches the log as `plot-fleetd nothing-done <branch>: refused — pr-open: plot-dispatch: the PR index records ...` on the error stream (`registryd.ts:2181`, `error: entry.outcome !== 'released'`). That line is true and names the PR.

The refusal repeats on every tick while the host stays unanswerable, because the desk keeps its `nothing-done` ending and `claimOnlyOnLocalEvidence` matches again. On a throttled Bitbucket host this produces one `fleetd.err` line per desk per tick. The plan should state this or bound it.

The refusal word for a MERGED index row is `pr-open`. The restart controller refuses the same fact as `merged` (`dispatch-verbs.ts:213-217`, commit `0dc8c7a66`). An operator who reads both logs sees two words for one fact. The plan should use `merged` for a MERGED row, or say why it does not.

After slice 2, a pin failure and a lease refusal both make the bundle exit 1. The shell then re-fetches, finds the ref, and prints "could not delete origin/$br — the claim still locks the slice ... Retry: plot-dispatch.sh --release $br" (`plot-dispatch.sh:1851-1857`), and the push's stderr goes to `/dev/null`. For a lease refusal that sentence hides the cause (a commit landed after the read). For a pin failure it hides that nothing was attempted. The plan must give each cause its own sentence and must forward the bundle's stderr.

The success output does not name the pin. `plot-reap.sh` and `plot-loose-delete-command.mjs` print a restore command (`skills/plot/scripts/README.md:49`, `:93`). The release must print the pin ref and the restore command for a remote ref, `git push origin refs/plot/reaped/<branch>/<sha>:refs/heads/<branch>`, and the `summary:` line (`plot-dispatch.sh:1933`) should carry `pin=<ref>`.

`skills/plot-dispatch/SKILL.md:552` already states, in the release table, that a release refuses `merged` where the PR index holds a settled merged row, "read from the index file with no host call". On main that is false: `releaseClaim` reads no index. The row came in with `0dc8c7a66` ("a merged slice offers no restart") and appears to belong to the restart path. The plan names `SKILL.md` around `:561` and must also correct `:552`.

## 5. What the plan must add before its slices land

The open frequency question can be answered in part from the logs on this machine. The plot checkout's `fleetd.log`, `.log.1`, `.log.2` and `.log.3` (2026-11-25 to 2026-12-07) hold exactly one `nothing-done` line: `bug/a-release-holds-merges-on-its-own: released` in `fleetd.log.2:47680`. `fleetd.err` holds none. The `axsy-integrationlayer` checkout's `fleetd.log` and `fleetd.err` hold zero `nothing-done` lines. So the claim-only path ran at most once in about 12 days across both repositories. The plan should record this count and keep the Should tier.

To make the question answerable in future, slice 1 must add a marker to the log: either `via=claim-only` on the shell's `summary:` line, or a detail word from `gatherReadingsAndRelease` when `viaLocalEvidence` is true. Without it, the next count has the same blind spot.

Name how the reader resolves the backend word for `prIndexFile().read(backend)`. The board's `release-hold.ts:44-45` uses `estate.host.backend()`. The axsy checkout holds `index/bitbucket.json`, so a reader that guesses `github` reads nothing there and silently falls back to local evidence.

Add a test that a failed pin and a lease refusal each print their own sentence, and a test that the success output names the pin ref.

Add the `CLAUDE.md` paragraph for this index consumer, and the `SKILL.md:552` correction.
