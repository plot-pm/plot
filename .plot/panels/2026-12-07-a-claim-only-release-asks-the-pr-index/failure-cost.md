# Failure and cost juror

Position: amend

Lens: what happens when this change is wrong, and what it costs per release. Read on `docs/panel-w50` at `41f5a90c2`.

## 1. Stated cause against current code

The cause matches the code. `releaseClaim` returns `viaLocalEvidence()` for `localEvidence === 'claim-only'` at `packages/domain/src/workflows/dispatch-verbs.ts:568` (unanswered PR reading) and `:584` (`mergedUnread`). `release-claim-reader.ts:154` passes `claimOnly` to the script, and `plot-dispatch.sh:1687` skips the `pr-state`/`pr-merged` block. No index read exists on this path.

The bare delete is real: `plot-dispatch.sh:1850` runs `git push -q origin --delete "$br"` with no pin and no lease. `loose-delete-command.ts:116-120` pins first and deletes through `deleteRemoteBranch`, and `trees-git.ts:631-637` uses `--force-with-lease=refs/heads/<branch>:<tip>` on the delete.

One citation does not hold as written: `indexOpenHeads` and `indexMergedHeads` (`rules/known-pr.ts:60`, `:73`) return a `ReadonlySet<string>` of head names, not PR numbers. The `indexed: { open: number | null; merged: number | null }` reading needs a row filter or a new helper; the plan must name it.

## 2. Slices against their tests

Slice 1 has a contradiction on the `mergedUnread` path. `prReading` (`release-claim-reader.ts:93-101`) sets `mergedUnread` only after the host ANSWERED `pr-state` with a state other than OPEN or MERGED. On that path an indexed OPEN row is older than the host's answer, and the plan's own rule says "a host answer, where there is one, decides as today". The planned test "a mergedUnread reading with claim-only and an indexed OPEN row refuses" encodes the opposite: a stale OPEN row overrides a fresher host answer. On `mergedUnread` only the MERGED row is the missing answer, and only it should refuse.

The unanswered-reading tests (OPEN #12, MERGED) fail before the fix and pass after, as written. The guards (indexed null releases; an answered host reading ignores the index) are right.

`indexOpenHeads` counts draft OPEN rows (`known-pr.ts:73-74` filters only by state), while the plan says "a CLOSED or draft row is not read". Refusing on a draft OPEN row is the safer direction, since deleting the head ref of an open PR closes that PR; the plan must state which one it means and test it.

Slice 2's tests are sound: the git wrapper that pushes before forwarding the delete proves the lease, and the failed-pin unit test proves "no pin, no delete". Existing callers of `plot-dispatch.sh --release` in `test/reconcile/release.test.mjs`, `release-claim-only.test.mjs` and others now need `board/plot-pinned-delete.mjs` built in the copied scripts directory. CI builds bundles before tests (`ci.yml:231`); a local `test:contracts` run without `pnpm build:board` fails these tests. The slice should name that.

## 3. What can be destroyed or hidden

Slice 2 reduces destruction. Today a wrong release deletes a remote ref with no pin; after slice 2 the tip stays at `refs/plot/reaped/<branch>/<sha>` with a `reaped.tsv` row, and the lease refuses a commit pushed after the step-3 count (`plot-dispatch.sh:1782-1797`). The order stays safe: manifests clear first (`:1834-1846`), so a failed pin or a refused lease leaves the ref locking the slice and nothing hands it out twice.

Recovery has two limits the plan should state. The pin lives only in the clone that ran the release (fleetd's checkout), so a person on another machine cannot restore it by name. And `PinnedTips.prune` removes pins older than the age its caller passes (the port names 30 days), so recovery has a window.

Slice 1 adds no destructive step. Its failure mode is a claim kept too long: a stale OPEN row keeps refusing while the host stays unaskable, and the slice stays locked until the host answers or the PR pass rewrites the row. The refusal names the cause and nothing is deleted, so the cost is a delayed re-dispatch, not lost work. With the `mergedUnread` fix above, a persistent GraphQL refusal (`pr-merged` answering `unknown`) no longer keeps a claim stuck on an OPEN row the host already contradicted.

## 4. What a person or the fleet sees

The planned refusal sentence is false on the `mergedUnread` path: it says "the host could not be asked", but the host answered the PR state and failed only on the merge question. That path needs its own sentence, as `dispatch-verbs.ts:589-591` already has for the host-only case.

The shell's existing failure branch (`plot-dispatch.sh:1850-1858`) prints "could not delete origin/$br — the claim still locks the slice ... Retry: plot-dispatch.sh --release $br" for any non-zero exit. After slice 2 three causes reach that branch: a failed pin, a missing bundle, and a lease refused because work landed. For a failed pin the line is false (nothing was attempted), and "Retry" repeats forever when the cause persists (for example an unwritable `.plot/state/`). For a refused lease the next retry should refuse at step 3, and the line should say the tip moved. The bundle must exit with distinct codes for unpinned, lease-refused and delete-failed, and the shell must print one line per code, the way `loose-delete` names `unpinned` and `tip-moved`.

A missing bundle must refuse, never fall back to the bare delete. `claim_answer` (`plot-agent-manifest.sh:192`) returns nothing when its bundle is absent and the script proceeds; the pinned delete must not copy that pattern.

## 5. What the plan must add

Restrict the index refusal on the `mergedUnread` path to a MERGED row, give that path its own sentence, and change the planned test to "a mergedUnread reading with claim-only and an indexed MERGED row refuses; an indexed OPEN row does not override the host's answer".

Name the helper that returns PR numbers per head, and state whether a draft OPEN row refuses.

Give `plot-pinned-delete.mjs` distinct exit codes, and give the shell one line per code in place of the single "could not delete ... Retry" line. Add a test that a failed pin prints the pin line and not the delete line, and that a missing bundle refuses.

Cost is small and needs no change. The PR index on this machine is 545 KB (`.plot/state/index/github.json`), read and decoded once per release, and releases come from the nothing-done step and a person's button, not from every tick. One node start (about 40 ms per `CLAUDE.md`'s measurement) per release is negligible, and `--release` already starts node for `plot-claim-answer.mjs` (`plot-dispatch.sh:1755`). Reading the index only when `localEvidence` is `claim-only` and the host gave no answer would avoid the read on the board's path. The shell-line ratchet is payable: the bundle call plus a tip read replaces a one-line push, the per-code lines add a few, and the 2-line comment at `:296-297` plus a shorter verification block offset them. The plan should commit to the net count after the per-code lines are added.
