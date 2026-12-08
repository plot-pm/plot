# Panel: a-claim-release-prints-only-a-pin-it-wrote

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, failure-cost). All three read the plan, issue #4008 and the cited code; correctness ran the plan's two shell stub tests (both fail before the fix, pass after). None ran the full suites.

## What all three found

- **A crash after the delete still prints a false line (all three).** Node exits 1 on an uncaught throw — the same code as a failed delete. The plan sends exit 1 to "could not delete; the claim still locks the slice" and moves the remote re-check out of the shell, so a throw in the new read-back or `ls-remote` code after `deleteRemoteBranch` landed reads as a held lock although the remote branch is gone (`pinned-delete.ts:106`, top-level await). Required: the entry catches every exception and exits a distinct code (the `*` arm), so exit 1 means only "git refused the delete".
- **The verified pin does not reach the output (correctness, operator).** The shell captures the bundle's output with `2>&1` (`plot-dispatch.sh:1847`) and builds the "pinned at" ref from its own `$release_tip` (`:1859`); the bundle's read-back is never printed. Required: the shell prints the pin the bundle verified, and the read-back runs before the delete; a failed read-back gets its own line, not "the pin did not land".
- **The test file is not new (all three).** `packages/board/test/unit/pinned-delete.test.ts` exists; its exact-stderr case (`:52-57`, `could not delete origin/bug/x`) breaks with the new wording and its helper needs the read-back port. The plan must name both changes.
- **"deleted the claim ref" can claim another process's act (correctness, failure-cost).** Where the branch was already gone, the bundle exits 0 and the summary says `ref=deleted`. Required: say the branch was already gone.

## Where they add to each other

- operator: on a throttled host (Bitbucket) both the delete and the following remote check can fail; exit 1 then names no pin, and because `--release` frees the manifests before the delete (`:1829-1836`), a retry prints "Nothing to release" and nobody sees the restore command. Exit 1 must print the verified pin and its restore command. The 503-after-landing case gets no `fetch --prune`, so the local `origin/<branch>` ref stays; the bundle must delete it. The `*` line should name the next step (`pnpm build:board`, check `node`). The board's release button shows the new lines (`claim-release-shell.ts:19-24`); the loose button keeps its fixed message.
- correctness and failure-cost: one remote read answers both the exit-4 "moved" check and the presence check — `Refs.fetchRemoteHead` (`refs-remote-git.ts:56-63`) already answers present/absent/unknown; it needs a timeout. The moved-tip check comes first, from that one reading that carries the sha.
- failure-cost: the success path adds one local `rev-parse`; the failure path drops a full `git fetch --prune`, so cost goes down.

## A shared blind spot

All three examined the bundle's exits; none asked why `--release` frees the agent manifests before the ref delete. That order is what turns every failed or ambiguous delete into a state where a retry finds "nothing to release" — the exit-1 restore-command loss operator found is one instance. Deleting the ref before freeing the manifests (or freeing them only on a confirmed delete or a confirmed absent ref) would remove the class.

## Required amendments

1. The entry catches every exception and exits a distinct code; exit 1 means only that git refused the delete.
2. The read-back runs before the delete; the shell prints the pin the bundle verified, with its restore command, on every path where a pin exists — exit 1 included; a failed read-back has its own line.
3. One timed `fetchRemoteHead` reading serves the moved-tip check (first) and the presence check.
4. An already-absent branch prints "already gone", never "deleted"; the bundle prunes the local `origin/<branch>` ref after a landed delete.
5. Amend the existing `pinned-delete.test.ts` (exact stderr, read-back port) and name it as amended, not new; the `*` line names a next step.
6. Decide, in the plan, whether `--release` frees the manifests only after a confirmed delete or a confirmed absent ref.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
