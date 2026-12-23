Position: amend

## 1. Stated cause against current main

The cause matches the code. `skills/plot/scripts/plot-dispatch.sh:1847` captures `node "$pin_bundle" … 2>&1`, and `:1851` matches `[1-9]*`, so exit 1, 2, 127 and any other non-zero code take the retry arm.

In that arm, `:1852-1853` re-fetch and test `refs/remotes/origin/$br`; where the ref is gone, control falls through to `:1859-1860`, which builds `pinned at refs/plot/reaped/$br/$release_tip` from the shell's own variables and never from the bundle's stdout. On exit 2 or 127 the bundle never called `pin`, so that line can name a ref that does not exist.

Exit 1 drops the cause as stated: `deleteRemoteBranch` returns `failed<void>()` with no reason (`packages/domain/src/adapters/trees/trees-git.ts:636-643`), the entry prints `could not delete origin/<branch>` (`packages/board/src/server/entry/pinned-delete.ts:95`), and the shell's retry text at `:1854` discards `$pin_said`.

One part of the cause is weaker than the plan implies. `pin` already fails unless `git update-ref <ref> <sha>` exits 0 and the TSV row lands (`packages/domain/src/adapters/pinned-tips/pinned-tips-file.ts:103-120`), so on exit 0 or exit 1 from the bundle the pin was written. The false "pinned at" comes from the shell's catch-all arm, not from a pin that `pin` reported falsely. The read-back is defence in depth, not the fix.

The plan's line references are about three lines off from this worktree (`:1848` in the plan is `:1851` here); the code they describe is the same.

## 2. Whether the slice fixes what it claims, and its tests

The shell half fixes the reported defect: mapping `*` to a refusal that prints no pin removes the 127 and 2 paths that printed a ref the bundle never wrote.

The plan names `packages/board/test/unit/pinned-delete.test.ts` as new. It exists on main (from `c5bf22083`) with six cases. Its case "a failed delete with the remote still at the read tip exits 1" asserts the exact stderr `could not delete origin/bug/x\n`, and the "Exit 1 carries git's text" design changes that line, so the plan must name that case as updated, not only list new ones.

The failing-first unit case "a pin that does not read back exits 3" fails before the fix only by type error, because `PinnedDeletePorts` (`pinned-delete.ts:33-37`) has no read port. That is acceptable, but the plan should name the port the test replaces.

Both shell stubs fail before the fix and pass after: the 127 stub that deletes `origin/<branch>` reaches `:1859-1860` today and prints "pinned at"; the exit-1 stub's stderr is discarded at `:1854` today.

## 3. What the change can destroy, hide or stall

A crash exits 1, not some other code. An uncaught exception or unhandled rejection in Node exits 1, and `endEntry` (`packages/domain/src/adapters/entry-exit.ts`) only runs when `run` returns. Under the plan, the shell takes exit 1 as "could not delete; retry" and no longer verifies the remote, because the re-fetch block moves into the bundle. A crash after `deleteRemoteBranch` succeeded (in the read-back, the remote read, or a write) then prints "could not delete origin/<br> — the claim still locks the slice" while the ref is gone. Today's shell verification catches that case and the plan removes it. The plan must make the entry catch every exception in `run` and exit a code other than 1 (for example 5, printed by the `*` arm), or keep a remote check on the exit-1 arm.

The order of read-back and delete decides whether exit 3 is true. The plan says the read-back follows `pin`; it must state that the read-back runs before `deleteRemoteBranch`. A read-back after the delete that fails would exit 3, whose line says nothing was deleted, while the ref is gone.

A failed read-back is not the same as a pin that did not land. `update-ref` already exited 0, so the ref most likely exists. The exit-3 line for that case should say the pin could not be read back, and deletes nothing; that is recoverable and true.

The lease refusal must stay ahead of "present exits 1". The design text says present exits 1 and also says `4` is unchanged. Today `pinned-delete.ts:90-93` returns 4 where the remote holds another sha. The three-valued read must still carry the sha so present-at-another-sha exits 4 and present-at-the-read-tip exits 1; `git ls-remote --exit-code origin refs/heads/<branch>` prints the sha, so one call answers both.

`--exit-code` answers 2 for no matching ref and 128 for a failed call, so absent and unknown separate as the plan says. A timeout must map to unknown.

The absent-after-failed-delete path exits 0 for two different events: a push that landed behind a 503, and a ref another process deleted before our push (the lease then refuses with "stale info"). In the second case the shell's exit-0 line "deleted the claim ref origin/<br>" is false. The pin still holds the tip this command read, so the restore command is valid. The plan should print "origin/<br> is gone" for the verified-absent path, not "deleted".

Nothing in the change deletes more than today: every new exit path is a refusal or the same delete, and the manifests are already free on every non-zero path, as `:1830-1838` show.

## 4. What a person or the fleet sees, and false lines

Exit 0, pin written and branch deleted: true, if the shell prints the bundle's verified ref. The plan says the bundle prints the ref on stdout only after read-back, but the shell captures `2>&1` into `pin_said` (`:1847`) and builds the ref itself (`:1859`). The plan must say the shell prints the bundle's stdout, and split stdout from stderr, or the read-back has no effect on what the person sees.

Exit 3, pin failed: true, "could not pin <sha> — nothing was deleted".

Exit 4, lease refused: true, as long as the moved check stays first (see 3).

Branch already gone: false under the plan, as "deleted" (see 3).

Node missing (127): true under the plan, "the pinned delete exited 127 … nothing is known to be deleted". `bash` writes "command not found" inside the substitution, so `$pin_said` carries it.

Crash before the pin: exit 1 from Node, shown as "could not delete … retry" with a stack trace; the retry is safe and nothing was deleted, so the line is not harmful but misnames the cause.

Crash after the pin and before the delete: same as above; a pin exists that no line names. Recoverable, because the next `--release` pins the same sha again.

Crash after the delete: false line, "the claim still locks the slice" (see 3).

Exit 1 with git's error: true under the plan, once `deleteRemoteBranch` passes stderr as `failed(reason)` the way `checkoutSync` already does (`trees-git.ts:612-617`).

Read-back that fails: answers exit 3 if it runs before the delete; the line should name the read, not the pin.

## 5. What the plan must add before the slice lands

State that the read-back runs between `pin` and `deleteRemoteBranch`, and give its failure its own line.

Make the entry catch every exception in `run` and exit a code the shell maps to "unknown, verify", or keep a remote check on the exit-1 arm. Add a unit case where the delete succeeds and a later port throws, and a shell stub that deletes the ref and exits 1 with no "could not delete" text.

Keep the moved-sha check (exit 4) ahead of the present check, from one `ls-remote --exit-code` reading that carries the sha.

Print "gone" rather than "deleted" for the verified-absent path, and make the shell print the bundle's stdout ref instead of rebuilding it from `$release_tip`.

Name the existing test file as amended, including the exact-stderr case at its third `it`.

For the open question: `fetchRemoteHead` (`packages/domain/src/adapters/refs/refs-remote-git.ts:56-63`) already answers present, absent or unknown, but it fetches first and carries no sha, so it cannot answer exit 4. A new read on `refsRemoteGit` returning `{sha} | 'absent' | 'unknown'` avoids changing `RemoteShaReading` for its other callers.
