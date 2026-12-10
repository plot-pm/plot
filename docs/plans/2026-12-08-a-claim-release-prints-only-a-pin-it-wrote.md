# A claim release prints only a pin it wrote

> `plot-dispatch.sh --release` prints "pinned at" only after the pin ref is read back, takes the retry arm only for the pinned delete's exit 1, prints git's error text there, and refuses every other exit code with its own line.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4008
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-claim-release-prints-only-a-pin-it-wrote`
- **Rounds:** 1
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- `plot-dispatch.sh --release` no longer prints a recovery point that does not exist. It prints `pinned at refs/plot/reaped/<branch>/<sha>` only where that ref is read back: after a delete, and with the restore command where git refused the delete or the bundle threw after the read-back. It says `origin/<branch> was already gone` rather than `deleted` where the branch was absent, shows `git push`'s error text when the delete fails, and names the exit code and the next step when the pinned-delete bundle fails for another reason, such as a missing `node`.

<!-- Board impact: none on rendering. The helper script plot-dispatch.sh and the board bundle plot-pinned-delete.mjs change; no plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **The retry arm catches every non-zero code.** `skills/plot/scripts/plot-dispatch.sh:1848` matches `[1-9]*`, so exit 1 (delete failed), exit 2 (bad arguments or no repository), 127 (`node` not found) and a crash before the pin all take it.
- **A gone ref reads as a pin.** In that arm, the script re-fetches and, where `origin/<branch>` no longer exists, falls through to `:1856-1857` and prints `pinned at refs/plot/reaped/<branch>/<sha>`. On exit 2 or 127 the bundle never ran `pin`, so where another process deleted the ref meanwhile, the printed restore command names a ref that does not exist.
- **Exit 1 drops the cause.** `deleteRemoteBranch` (`packages/domain/src/adapters/trees/trees-git.ts:636-643`) answers `failed()` with no reason, the entry prints `could not delete origin/<branch>` (`packages/board/src/server/entry/pinned-delete.ts:95`), and the shell's retry text at `:1851` prints neither that line nor git's stderr.

## Design

### Approach

- **`[decision-verdict-in-the-bundle]` The bundle answers the outcome, and the shell prints it.** `pinned-delete.ts` decides what happened and exits with one code per outcome; the shell's case maps each code to its line and runs no `git fetch` or `rev-parse` of its own. The re-fetch-and-verify block at `:1849-1853` moves into the bundle, which lowers the shipped shell's command count for `scripts/check-shell-lines.sh`.
- **The pin is read back before the delete.** After `pin` answers and before `deleteRemoteBranch`, the entry reads `refs/plot/reaped/<branch>/<sha>` back through `Refs.resolve`. A read that fails exits 3 with `could not read <pin> back — nothing was deleted`; a read that answers another sha exits 3 with `<pin> reads back as <other>, not <sha>`.
- **The bundle's stdout carries the verified pin, and the shell prints it.** Stdout is one line, `<state> <pin>`, written only after the read-back: `deleted` where the push succeeded, `gone` where it failed and origin no longer holds the branch, and `pinned` on exit 1 and on exit 5 after the read-back. The shell captures stdout alone and reads the pin from it, so the restore command it prints names the ref the bundle verified, never one it builds from its own variables. The bundle's stderr passes through to the caller as it is, and the board's release button shows it through `claimReleaseShell`.
- **One timed remote reading verifies a failed delete.** Where `deleteRemoteBranch` fails, the entry calls `Refs.fetchRemoteHead` once (`git fetch -q origin <branch>`, then `git ls-remote --heads`, each bounded at 30 s). On `present`, a fetch that lands also moves `refs/remotes/origin/<branch>`; the entry resolves that ref first and exits 4 where it names another sha. `present` at `<sha>` exits 1. `absent` exits 0, which covers a host that answered 503 on a push that landed. `unknown` exits 1 with a line that says the remote could not be read.
- **An absent branch is "already gone", and its tracking ref goes.** On `absent` the bundle writes `gone`, the shell prints `origin/<branch> was already gone` and `summary: … ref=gone`, because another process may have deleted the branch. The bundle drops `refs/remotes/origin/<branch>` through `Trees.dropRemoteTracking` (`git update-ref -d`), which replaces the `git fetch --prune` the shell ran before.
- **Exit 1 carries git's text and the pin.** `deleteRemoteBranch` passes the push's stderr as its `failed(reason)`, and the entry prints it after `could not delete origin/<branch>:`. The shell prints the verified pin with its restore command and the retry command, because a retry after a push that landed finds no ref and no manifest and answers "Nothing to release".
- **A throw exits 5.** The entry catches every exception in `run` and exits 5, so exit 1 means only that git refused the delete. A throw after a landed delete reads as `*`, never as a lock that still stands. A throw after the read-back also writes `pinned <pin>` on stdout, the form exit 1 uses, and the shell's `*` arm prints that pin with its restore command; a throw before the read-back writes no stdout, and the arm prints no pin. An error while the bundle module loads still exits 1 from Node; the bundle is built and loaded before `run`, so that case precedes any pin.
- **The shell takes the retry arm for exit 1 only.** The case reads `0` (print `deleted the claim ref` or `was already gone`, and the pin), `1` (the pin, its restore command and the retry command), `3`, `4` (`nothing was deleted, and the manifests are already free`), and `*` (`the pinned delete exited <code>; nothing is known to be deleted, and the manifests are already free.` and the next step: check that `node` runs, run `pnpm build:board`, retry). The manifests are already free on every non-zero path, and each refusal says so.
- **`[decision-manifests-first]` `--release` keeps freeing the manifests before the ref delete.** Decided 2026-12-08 on the panel's question. Every path where a pin exists now prints it with its restore command, so a retry that answers "Nothing to release" no longer hides the recovery point. Deleting the ref first would bring back the failure the block's comment records: no ref, and a manifest still naming the branch, which hands the slice out twice. Exit 5 names the pin too where the throw came after the read-back. A throw before the read-back leaves no verified pin to name; the next `--release` pins the same sha again where the ref still exists.

### Open Questions

- [x] `[question-port-home]` Does the three-valued remote read belong on `Refs` beside `remoteSha`, or on the `refsRemoteGit` adapter only? Answered 2026-12-08: neither needs a new read. `Refs.fetchRemoteHead` already answers `present`, `absent` or `unknown` with a 30 s timeout, and the tracking ref it moves answers the moved-tip check. `remoteSha` stays unchanged.

## Slices

### Verified pin

- `bug/a-claim-release-prints-only-a-pin-it-wrote` — the pinned-delete bundle verifies the pin and the remote, exits one code per outcome, and `--release` maps each code to its own line <!-- tests: tests that fail before the fix. packages/board/test/unit/pinned-delete.test.ts (amended: the portsWith fixture gains the read-back, fetchRemoteHead and dropRemoteTracking ports, and the exact-stderr case for exit 1 now reads `could not delete origin/bug/x: <reason>`): a pin that cannot be read back and one that reads back as another sha each exit 3 with their own line and print no ref; a failed delete with the remote absent exits 0, prints `gone <pin>` and drops the tracking ref; a failed delete with the remote present exits 1 and prints the reason and `pinned <pin>`; an unknown remote exits 1 and prints `pinned <pin>`; a moved tracking ref exits 4; a throw in the delete or the fetch exits 5 and prints `pinned <pin>`; a throw in the pin exits 5, prints no ref and deletes nothing. test/reconcile/release-claim-only.test.mjs: a stub that deletes origin/<branch> and exits 127 prints no "pinned at" and names exit 127 and the next step; a stub that writes "error: failed to push" and `pinned <pin>` and exits 1 carries that text and the pin's restore command; a stub that deletes the ref and answers `gone <pin>` prints "was already gone" and `ref=gone`; a stub that deletes the ref, writes `pinned <pin>` and exits 5 prints the pin's restore command; a stub that exits 5 with no stdout prints no pin --> → #4011

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the module doc of `pinned-delete.ts` (exit codes and stdout); the comment above the case at `plot-dispatch.sh:1840-1842`; the `plot-dispatch.sh` row in `skills/plot/scripts/README.md` if it names the release output. `skills/plot-dispatch/SKILL.md` needs a check for a quoted `pinned at` line.
