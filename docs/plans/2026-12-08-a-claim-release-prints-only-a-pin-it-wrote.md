# A claim release prints only a pin it wrote

> `plot-dispatch.sh --release` prints "pinned at" only after the pin ref is read back, takes the retry arm only for the pinned delete's exit 1, prints git's error text there, and refuses every other exit code with its own line.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4008
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-claim-release-prints-only-a-pin-it-wrote`
- **Rounds:** 1

## Changelog

- `plot-dispatch.sh --release` no longer prints a recovery point that does not exist. It prints `pinned at refs/plot/reaped/<branch>/<sha>` only where that ref is read back, shows `git push`'s error text when the delete fails, and names the exit code when the pinned-delete bundle fails for another reason, such as a missing `node`.

<!-- Board impact: none on rendering. The helper script plot-dispatch.sh and the board bundle plot-pinned-delete.mjs change; no plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **The retry arm catches every non-zero code.** `skills/plot/scripts/plot-dispatch.sh:1848` matches `[1-9]*`, so exit 1 (delete failed), exit 2 (bad arguments or no repository), 127 (`node` not found) and a crash before the pin all take it.
- **A gone ref reads as a pin.** In that arm, the script re-fetches and, where `origin/<branch>` no longer exists, falls through to `:1856-1857` and prints `pinned at refs/plot/reaped/<branch>/<sha>`. On exit 2 or 127 the bundle never ran `pin`, so where another process deleted the ref meanwhile, the printed restore command names a ref that does not exist.
- **Exit 1 drops the cause.** `deleteRemoteBranch` (`packages/domain/src/adapters/trees/trees-git.ts:636-643`) answers `failed()` with no reason, the entry prints `could not delete origin/<branch>` (`packages/board/src/server/entry/pinned-delete.ts:95`), and the shell's retry text at `:1851` prints neither that line nor git's stderr.

## Design

### Approach

- **`[decision-verdict-in-the-bundle]` The bundle answers the outcome, and the shell prints it.** `pinned-delete.ts` decides what happened and exits with one code per outcome; the shell's case maps each code to its line and runs no `git fetch` or `rev-parse` of its own. The re-fetch-and-verify block at `:1849-1853` moves into the bundle, which lowers the shipped shell's command count for `scripts/check-shell-lines.sh`.
- **The pin is read back before it is named.** After `pin` answers, the entry reads `refs/plot/reaped/<branch>/<sha>` back through a `Refs` read and prints it on stdout only where it resolves to `<sha>`. A pin that does not read back exits 3, as an unlanded pin does today.
- **A failed delete is verified against the remote.** Where `deleteRemoteBranch` fails, the entry asks the remote whether `refs/heads/<branch>` still exists with a three-valued read (present, absent, unknown) over `git ls-remote --exit-code origin refs/heads/<branch>`, where exit 2 means absent. Absent with a verified pin exits 0, which covers a host that answered 503 on a push that landed. Present exits 1. Unknown exits 1 with a line that says the remote could not be read.
- **Exit 1 carries git's text.** `deleteRemoteBranch` passes the push's stderr as its `failed(reason)`, and the entry prints it after `could not delete origin/<branch>:`.
- **The shell takes the retry arm for exit 1 only.** The case reads `0` (print the deleted and pinned lines), `1` (print the bundle's text and the retry command), `3`, `4` (unchanged), and `*` (print `the pinned delete exited <code>: <text>; nothing is known to be deleted` and exit 1). The manifests are already free on every non-zero path, and the refusal says so, as the `4` line does today.

### Open Questions

- [ ] `[question-port-home]` Does the three-valued remote read belong on `Refs` beside `remoteSha`, or on the `refsRemoteGit` adapter only? `remoteSha` answers `unknown` for both a failed call and no such branch (`ports/refs.ts:976-980`), so it cannot be reused as is.

## Slices

### Verified pin

- `bug/a-claim-release-prints-only-a-pin-it-wrote` — the pinned-delete bundle verifies the pin and the remote, exits one code per outcome, and `--release` maps each code to its own line <!-- tests: tests that fail before the fix. packages/board/test/unit/pinned-delete.test.ts (new): a pin that does not read back exits 3 and prints no ref; a failed delete with the remote absent and the pin verified exits 0 and prints the ref; a failed delete with the remote present exits 1 and prints the reason the port gave. test/reconcile/release-claim-only.test.mjs: a copied scripts dir whose board/plot-pinned-delete.mjs is a stub that deletes origin/<branch> and exits 127: --release prints no "pinned at" (fails before the fix) and names exit 127; a stub that writes "error: failed to push" to stderr and exits 1 with the ref present: the output carries that text --> → #4011

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the module doc of `pinned-delete.ts` (exit codes and stdout); the comment above the case at `plot-dispatch.sh:1840-1842`; the `plot-dispatch.sh` row in `skills/plot/scripts/README.md` if it names the release output. `skills/plot-dispatch/SKILL.md` needs a check for a quoted `pinned at` line.
