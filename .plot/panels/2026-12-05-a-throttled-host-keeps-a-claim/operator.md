# Operator juror: a-throttled-host-keeps-a-claim

Position: amend

Lens: an operator who runs a fleet on a Bitbucket repository with an 800-request-an-hour token.

Method: I read the plan, issue #2783 (`gh issue view`), and the code at `b743222c6` in this worktree. I ran no test and changed no file except this one. Every claim below comes from reading the code.

## 1. Does the plan solve the stated problem?

The defect in the code is real. `prReading` (`packages/fleet/src/shared/release-claim-reader.ts:89`) returns `failed()` or `unaskable()` when `prMerged` gives no answer, and it drops the `prState` answer it already holds. `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts:554-565`) reads that as a licence when `localEvidence` is `'claim-only'`. Then `claimReleaseShell(...).release(branch, { claimOnly: true })` (`release-claim-reader.ts:150`) skips the script's whole PR block (`skills/plot/scripts/plot-dispatch.sh:1687-1716`). The plan cites the parser line `:296-298` for this skip. The skip itself is at `:1687`.

**The motivation's mechanism is wrong for the case the plan names: a 429 on Bitbucket.** A throttled `pr-merged` does not fail. It answers `unknown`:

- In `plot-host.sh` `pr-merged` (`:4055-4063`), a failed `bb_branch_query` goes to `miss_or_unknown` (`:661`). That function prints `unknown` to stdout and exits 0. It never calls `failed_code`, so the throttle code 5 (`:687-692`) does not reach `pr-merged`.
- In `host-shell.ts`, `prMergedOn` (`:448-464`) maps exit 3 to `answered('unknown')` and exit 0 with `unknown` to `answered('unknown')`.
- So with a real 429 on the second call, `prReading` takes the answered branch (`release-claim-reader.ts:93-98`) and sets `open: state === 'OPEN'` and `merged: … || state === 'MERGED'`. **An OPEN or MERGED state already refuses `pr-open` today.** The scenario in the issue does not happen through `plot-host.sh` as it ships.

`prMerged` gives no answer only on exit 4 (`unaskable`), an argument error, a spawn failure or unparseable stdout. The fix is still a correct defence for those cases. But the Must tier and the claim "A Bitbucket fleet on an 800-per-hour token reaches it first" overstate what the code shows.

**The plan does not see the case that a real throttle produces.** At `:94` and `:97`, `merged.value === 'merged'` folds `unknown` into "not merged". With a CLOSED state or no PR, plus `unknown`, the domain reads a clean answer and releases without `viaLocalEvidence`. The shell then runs *without* `--claim-only`, asks `pr-merged` again, and refuses with "could not say whether … ever merged" (`plot-dispatch.sh:1708-1712`). The data is safe because the shell asks a second time. But the domain decision is wrong: it says "release", and the shell overrules it. The shell's second ask also spends one more request from a throttled bucket.

## 2. Is the slice split right, and does each test fail before the fix?

One slice is the right size. The `dispatch-verbs` tests the plan lists (OPEN + `mergedUnread` + claim-only refuses, MERGED likewise, CLOSED + `mergedUnread` + claim-only releases `viaLocalEvidence`) are pure and fail before the fix, because no partial form exists yet.

**The `release-claim-reader` test as written does not fail before the fix**, for two reasons:

- The existing harness (`packages/fleet/test/unit/release-claim-reader.test.ts:13-22`) builds a repo with no branch and no manifest. So `claimed` is false, and `releaseClaim` returns `hadClaim: false` before it reads `pr` (`dispatch-verbs.ts:534-536`). The test must make the branch claimed through a remote ref that `refs.listBranches(true)` lists. It must also stub `plot-dispatch.sh`, so that the test can tell whether a release ran.
- "prMerged fails with a 429 refusal" is not what `plot-host.sh` does (see section 1). If the stub exits 5 for `pr-merged`, the test shows a path the shipped script never takes. If the stub copies the script (`unknown`, exit 0), the test passes before the fix.

## 3. What can go wrong when this ships, as the operator sees it?

- **Board buttons.** The Delivery tab's loose-branch release button and `/api/release-claim` call `gatherReadingsAndRelease` with the default `localEvidence: 'unknown'`. The only caller with `'claim-only'` is fleetd's nothing-done step (`registryd.ts:2101-2104`, `registryd-main.ts:3535-3541`). So the change has no effect on any button. The operator meets it only in the fleetd log line `plot-fleetd nothing-done <branch>: refused — <detail>` (`registryd.ts:2177-2183`).
- **Refusal text.** For a partial OPEN or MERGED reading, the operator now gets `has a pull request (#N, OPEN)`. That is better than today, because it names the PR. For a partial CLOSED or no-PR reading without claim-only evidence, the plan keeps the "could not ask the host about … pull requests" sentence. That sentence is false: the host did answer the PR question, and only the merged question failed. The changelog says "the refusal text is unchanged". The operator then checks `pr-state`, sees it work, and does not know the cause was the merged question, or that the next tick asks again.
- **Request budget.** A refused nothing-done desk is decided again on every tick. While the host throttles, each pass spends `prOpen` + `prState` + `prMerged`, three calls for each desk, plus the shell's own two calls on the unknown-merged path described above. The plan adds no calls, but it also does not stop the spend. Nothing here reads the host's `backoffUntil`. That is acceptable for this slice, and the plan should state it.
- **Irreversible path.** After the fix, local evidence licenses a release only where the state is CLOSED or there is no PR. A claim-only branch carries no work, so deleting its ref loses at most a claim commit. The shell's step-3 refusal of a file-changing remote commit still holds. I found no new destructive path.

## 4. Open questions

The plan says "None". One question is missing: **is an answered `prMerged` of `unknown` the same as an unread one?** I recommend yes. Set `mergedUnread: true` for both `!isAnswered(merged)` and `merged.value === 'unknown'`, so that the domain decision matches what the shell decides (`plot-dispatch.sh:1702-1712` handles `*:unknown` the same way as a failed call).

## 5. Required amendments

1. **Motivation:** state that a throttled `pr-merged` answers `unknown` (`plot-host.sh:661`, `host-shell.ts:450-456`) and that an OPEN or MERGED state already refuses on that path. Name the real triggers of `failed()`: exit 4, argument errors, spawn failure, unparseable output. Correct the skip citation to `plot-dispatch.sh:1687-1716`. Re-argue the MoSCoW tier from that. Should is the honest tier unless a real trigger on Bitbucket is shown.
2. **Design › Approach:** fold `merged.value === 'unknown'` into the partial form (`mergedUnread: true`). Do not let it read as `merged: false`.
3. **Design › Approach (refusal text):** give the partial non-claim-only refusal its own detail, for example "the host answered #N CLOSED but could not say whether the branch ever merged — the next tick asks again". Update the changelog line "refusal text is unchanged" to match.
4. **Slices › test note:** make the reader test claim the branch (a remote ref that `listBranches(true)` lists) and stub `plot-dispatch.sh`. Make the `pr-merged` stub copy the shipped script: `unknown` with exit 0 for the throttle case, and a non-zero, non-3 exit for the failure case. Assert that no release runs.
