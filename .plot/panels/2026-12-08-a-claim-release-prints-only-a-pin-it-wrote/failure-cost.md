Position: amend

## 1. Stated cause against current main

The cause matches the code at `a5f0a25bf`. `skills/plot/scripts/plot-dispatch.sh:1848` reads `[1-9]*)`, so exit 1, 2, 127 and any crash code take the same arm. That arm runs `git fetch -q --prune origin` and `git rev-parse` (`:1849-1850`) and only refuses where `origin/<br>` still exists; otherwise it falls through to `:1856-1857` and prints `pinned at refs/plot/reaped/<br>/<sha>` built from `$release_tip`, not from anything the bundle wrote.

The shell's success line never reads the bundle's stdout: `pin_ref` at `:1856` is composed locally, and `:1930` prints `pin=${pin_ref:-none}` in the summary. So the false pin reaches both the restore line and the `summary:` line.

`deleteRemoteBranch` answers `failed()` with no reason (`packages/domain/src/adapters/trees/trees-git.ts:636-643`), and the entry prints only `could not delete origin/<branch>` (`packages/board/src/server/entry/pinned-delete.ts:95`). The shell's exit-1 text at `:1851` prints neither. The Motivation's citations are correct.

On the exit-0 path today the pin is real: `pinnedTipsFile.pin` (`packages/domain/src/adapters/pinned-tips/pinned-tips-file.ts`, the `pin` arm) answers `ok` only after `git update-ref` exits 0 and the `reaped.tsv` row is appended. The read-back therefore guards a case current code cannot produce; it is cheap insurance, not the fix. The fix is the narrowed case arm.

## 2. Each slice against its claim and its tests

The narrowed case arm fixes the stated defect: exit 2 and 127 no longer fall through to the pin line, and the `*` line names the code. The stub test in `test/reconcile/release-claim-only.test.mjs` (stub deletes `origin/<branch>` and exits 127) fails before the fix, because today the re-fetch sees no ref and prints `pinned at`, and passes after. That test is sound.

The plan calls `packages/board/test/unit/pinned-delete.test.ts` new. It exists, with six cases (lines 36-71). One of them, "a failed delete with the remote still at the read tip exits 1", asserts the exact stderr `could not delete origin/bug/x\n`; appending `: <reason>` breaks it. The slice must name that test as changed, not count it as failing-first.

"A pin that does not read back exits 3 and prints no ref" fails before the fix only if the test's port double makes `pin` answer `ok` while the read-back answers absent; with the real adapter that state is unreachable. The test is valid as a unit contract but does not show a user-visible defect.

"A failed delete with the remote absent and the pin verified exits 0" fails before the fix (today it exits 1 because `remoteSha` collapses absent into `unknown`, `refs-remote-git.ts:88-97`). Sound.

## 3. What the change can destroy, hide or stall

Ref deleted with no pin: not reachable. The entry pins before it deletes (`pinned-delete.ts:80-85`), and the plan keeps that order. The plan must state that the read-back runs before `deleteRemoteBranch`, not after the delete; "after `pin` answers" plus "exits 3, as an unlanded pin does today" implies it but does not say it.

Pin claimed that does not exist: closed for exit 2, 127 and any code other than 0, 1, 3, 4, provided the shell's `0` arm stays the only one that prints `pinned at`.

A crash after the delete still exits 1. An uncaught throw in the new read-back or `ls-remote` code rejects the top-level `await` at `pinned-delete.ts:106`, and Node exits 1, not a distinct code. The shell's new `1` arm prints "the bundle's text and the retry command" and no longer re-fetches, so a delete that landed before the throw reads as a lock that still stands. The pin exists and a retry ends in "holds no claim … Nothing to release" (`:1810-1812`), so nothing is lost, but the line is false. The entry must catch a throw and exit a code the shell maps to `*`, or the `1` text must say only what the bundle verified.

Manifest cleared before a refusal: unchanged and already accepted by the design. Manifests clear at `:1830-1837` before the bundle runs, so every non-zero exit, including the new `*`, leaves the manifests free and the ref possibly locking. The `*` line's "nothing is known to be deleted" is true and names the state; it must also say the manifests are free, as the plan proposes.

Exit 0 on "remote absent, pin verified" covers a 503 on a push that landed, and also a ref that another process deleted, possibly after moving it. In that case the shell prints "deleted the claim ref origin/<br>" and `ref=deleted`, which claims an act this process may not have done, and the pin holds `$release_tip`, not the tip the other process removed. The work is recoverable from the other actor's side, not from this pin. The `0` arm must not distinguish the cases unless the bundle reports which one held; the plan should either add that distinction to stdout or word the line as "origin/<br> is gone".

Retry loop: none. No caller re-runs `--release` on exit 1; the shell prints the command for a person. The new `ls-remote` must carry a timeout (`REMOTE_TIP_TIMEOUT_MS`, as `remoteSha` does) so a hung host stalls one release for a bounded time.

## 4. What a person or the fleet sees

Exit 1 now carries git's stderr after `could not delete origin/<branch>:`, which is the requested improvement. On the `1` arm with remote `unknown`, the line says the remote could not be read; that is true.

The shell captures stdout and stderr together (`pin_said=$(… 2>&1)`, `:1844`). On the `1` arm the shell prints that whole capture, so a multi-line git error or a stack trace reaches the operator unfiltered. That is acceptable for a refusal but the plan should say the text is printed as-is.

`skills/plot-dispatch/SKILL.md:560` quotes the `pinned at …` line and the `pin=<ref>` summary field; neither changes on the success path, so the check the plan asks for passes if the `0` arm text is unchanged.

## 5. Missing before the slice lands

The open question `[question-port-home]` has an existing answer the plan does not cite: `Refs.fetchRemoteHead` (`ports/refs.ts`, implemented at `refs-remote-git.ts:56-63`) already answers `present`, `absent` or `unknown`. It fetches first and falls back to `ls-remote --heads`. Reusing it, or extending `remoteSha` to answer absent from an empty `ls-remote` stdout at exit 0, avoids a second network call: today the failure path already runs one `ls-remote` for the exit-4 check, and the plan adds another. One read can answer both moved and absent.

The plan must list the existing unit test whose expected stderr changes, and drop "(new)" from the test file.

The plan must state that the entry catches a throw and exits a code the shell treats as `*`, so a crash after a landed delete never reads as exit 1.

The plan must state the read-back runs before the delete.

Cost per release: the success path adds one local `git rev-parse` (milliseconds). The failure path removes the shell's `git fetch --prune origin` of every ref and adds one or two `ls-remote` calls of one ref; net cheaper. No cost objection.
