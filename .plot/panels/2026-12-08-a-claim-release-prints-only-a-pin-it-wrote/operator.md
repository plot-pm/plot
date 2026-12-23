Position: amend

## 1. Stated cause against main

Main at `a5f0a25bf` matches the plan. `skills/plot/scripts/plot-dispatch.sh:1845` opens `case $?`, `:1848` matches `[1-9]*`, `:1849-1853` re-fetch and print the retry text, and `:1856-1857` print `pinned at refs/plot/reaped/$br/$release_tip` whenever `origin/$br` is gone, with no check that the bundle ran `pin`.

`packages/board/src/server/entry/pinned-delete.ts:95` prints `could not delete origin/<branch>` with no cause, and `packages/domain/src/adapters/trees/trees-git.ts:636-643` returns `failed()` with no reason, while `checkoutSync` in the same file (`:613-617`) already passes git's stderr as `reason`, so the plan's change follows an existing pattern.

The shell captures the bundle with `2>&1` (`:1844`), so `pin_said` holds stdout and stderr together; the plan's "print the bundle's text" works with that capture as it is.

## 2. Slices and failing-first tests

The slice fixes the false pin line: once the `*` arm refuses exit 2 and 127 by code, and arm `1` prints no pin, no non-zero path reaches `:1857`.

`packages/board/test/unit/pinned-delete.test.ts` already exists, with six cases (`:36-71`). The plan calls it "(new)". The case at `:52-57` asserts the exact stderr `could not delete origin/bug/x\n`, and the plan's `could not delete origin/<branch>: <reason>` changes that string. The plan must name this test as amended. Otherwise a worker meets a red existing test and has to decide by itself whether to edit it.

The test for exit 127 in `test/reconcile/release-claim-only.test.mjs` fails before the fix: the stub deletes the ref, `[1-9]*` re-fetches, finds no ref and prints `pinned at`. The test for exit 1 with stderr text also fails before the fix, because `:1851` drops `pin_said`. Both tests fail before the fix and pass after it.

The test "a pin that does not read back exits 3" needs a new port read in `PinnedDeletePorts` (`:33-37`). The fixture `portsWith` (`:10-25`) gets that field, so every existing case changes its setup. The plan must say this.

## 3. What it can destroy, hide or stall

Nothing new is deleted. The bundle still pins before it deletes, and the lease still guards the delete.

A Bitbucket host that throttles can fail both the push and the `ls-remote` that follows it. The plan answers exit 1 "the remote could not be read" and prints the retry command. If the push landed, the retry finds no ref and no manifest, because the manifests were freed at `:1829-1836`. It then prints `holds no claim … Nothing to release.` at `:1812` and exits 0, and the restore command never reaches the operator, although the pin was read back before the delete. Exit 1 must name the verified pin ref and its restore command whenever the pin was read back, whatever the remote read answered.

On "absent" (a host answered 503 on a push that landed), the bundle exits 0 but runs no `fetch --prune`. The current arm at `:1849` prunes the tracking ref. After the change, `refs/remotes/origin/<branch>` stays on this machine until the next fetch, and a local reader of that ref still sees the claim. The bundle must delete the tracking ref, or the shell must keep one `fetch --prune` on that path.

When the bundle throws, Node exits 1, not 2 or 127. The Motivation lists "a crash before the pin" among the cases the fix covers, but a crash still lands in arm `1`. It prints a stack trace as the reason and offers a retry. The output no longer names a false pin, so this is safe. The plan must state that a crash exits 1, or the bundle must catch errors and exit with a separate code.

## 4. What a person or the fleet sees

On the board, the release button runs `--release` through `claimReleaseShell` (`packages/domain/src/adapters/claim-release/claim-release-shell.ts:19-24`), called from `packages/fleet/src/shared/release-claim-reader.ts`. A non-zero exit with stderr text becomes the refusal sentence the board shows, and exit 0 shows stdout. The new `*` line and git's push text reach the board's detail through this path. An exit 1 that carries the pin ref would also reach the board.

The `*` line `the pinned delete exited <code>: <text>; nothing is known to be deleted` is true for exit 2 and 127. It names no next action. It must say what to run: `run pnpm build:board` or check `node` for 127, and `--release <branch>` again once that is fixed. The missing-bundle refusal at `:1822` already gives this kind of instruction.

fleetd's nothing-done lines are not affected. `registryd-main.ts:4662` and `worker-loop.ts:1403` only point at `plot-dispatch.sh --release <branch>`, and neither reads its output.

The loose button does not change. `packages/fleet/src/shared/loose-delete-command.ts:120-123` calls `deleteRemoteBranch` and prints its own fixed sentence. A new `reason` on `failed` is additive, so that path prints the same text. The same 503-landed gap exists there, and it is outside this plan's scope.

## 5. What the plan must add

Name `pinned-delete.test.ts:52-57` as an amended test, and the `portsWith` fixture as gaining the read-back port.

On exit 1, print the verified pin and its restore command, so a retry that answers "Nothing to release" does not hide the recovery point. Add a test where the remote is unknown, the pin is verified, and the output carries the ref.

Prune or delete `refs/remotes/origin/<branch>` on the "absent" outcome, which replaces the `fetch --prune` that moves out of the shell.

State that an uncaught throw exits 1. Add a next action to the `*` line.

Answer `[question-port-home]` before the slice starts. Put the three-valued read on the `Refs` port beside `remoteSha`, because the entry reaches every world read through `PinnedDeletePorts` as a `Pick` of a port, and the layering rule puts adapter-only reads behind a port.

The shell-line ratchet passes: the slice removes the five lines at `:1849-1853` and adds one `*` arm, so `scripts/check-shell-lines.sh` counts fewer lines. The decision moves into a tested bundle, which follows the launcher target in `docs/shell-and-domain.md`.
