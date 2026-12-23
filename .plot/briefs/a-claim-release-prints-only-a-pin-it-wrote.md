## Implementation brief — a-claim-release-prints-only-a-pin-it-wrote (slice: Verified pin)

- **Plan (canonical):** `docs/plans/2026-12-08-a-claim-release-prints-only-a-pin-it-wrote.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/a-claim-release-prints-only-a-pin-it-wrote` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Issue #4008. One slice, nothing above or below it. The earlier slice `bug/a-claim-release-pins-what-it-deletes` created `plot-pinned-delete.mjs`; this slice changes that bundle and the `--release` case that reads it.

### What to build

`plot-dispatch.sh --release` (`skills/plot/scripts/plot-dispatch.sh`, the block after `pin_said=$(node "$pin_bundle" ...)`, near `:1845-1860`) takes the retry arm for `[1-9]*`, so exit 2 (bad arguments, no repository), 127 (`node` missing) and any crash before the pin all take it. The arm re-fetches; where `origin/$br` is gone it falls through and prints `pinned at refs/plot/reaped/$br/$release_tip` for a ref the bundle never wrote. On exit 1 the bundle's only text is `could not delete origin/<branch>` (`packages/board/src/server/entry/pinned-delete.ts`, last `warn`), and the shell prints neither that line nor git's stderr, because `deleteRemoteBranch` answers `failed<void>()` with no reason (`packages/domain/src/adapters/trees/trees-git.ts:636-643`).

The change moves the decision into the bundle and leaves the shell a plain map from exit code to line:

1. **Read the pin back before naming it.** After `pinnedTips.pin` answers, read `refs/plot/reaped/<branch>/<sha>` through a `Refs` read. Print it on stdout only where it resolves to `<sha>`. A pin that does not read back exits 3.
2. **Verify a failed delete against the remote.** Where `deleteRemoteBranch` fails, ask the remote about `refs/heads/<branch>` with a three-valued read (present, absent, unknown) over `git ls-remote --exit-code origin refs/heads/<branch>` (exit 2 means absent). Absent with a verified pin exits 0 and prints the ref (a host that answered 503 on a push that landed). Present exits 1. Unknown exits 1 with a line saying the remote could not be read. The existing exit-4 check (`origin/<branch>` moved to another sha) stays first.
3. **Exit 1 carries git's text.** `deleteRemoteBranch` passes the push's stderr as `failed(reason)`; the entry prints it after `could not delete origin/<branch>:`.
4. **The shell's case reads `0`, `1`, `3`, `4`, `*`.** `1` prints the bundle's text and the retry command. `*` prints `the pinned delete exited <code>: <text>; nothing is known to be deleted` and exits 1. The shell runs no `git fetch` or `rev-parse` of its own in this block; the re-fetch-and-verify moves into the bundle. The manifests are already free on every non-zero path, and the refusal says so, as the `4` line does today. The `pinned at` line prints on exit 0 only.

### Settled decisions — do not re-derive them

**The bundle decides, the shell prints** (`[decision-verdict-in-the-bundle]`). The shell cannot read a pin back or tell absent from unknown without the same `git` calls the bundle already makes through ports; a second implementation in bash is a second reader free to drift. The move also removes the re-fetch block from the shipped shell, which pays for any lines this slice adds under `scripts/check-shell-lines.sh`.

**Open question `[question-port-home]` — decide it, record the answer in the PR body.** `Refs.remoteSha` (`ports/refs.ts:965-980`) answers `unknown` for both a failed call and no such branch, so it cannot be reused for the absent/unknown split. Recommended: add a `remoteRef(branch)` read on the `Refs` port beside `remoteSha`, answering `present | absent | unknown`, implemented in `refs-remote-git.ts` (the adapter that already holds the network call — `refs-git.ts` holds none and answers `unaskable`). Put the type in the port and nothing runtime there (layering rule). Leave `remoteSha` unchanged; its callers depend on its current answers.

**No `git` in the entry.** `pinned-delete.ts` calls ports only. The entry's `PinnedDeletePorts` already lists `refs: Pick<Refs, 'remoteSha'>`; extend it with the new read and the pin read-back, and have `pinnedDeletePorts` wire them.

**Rules carried over:** read the exit code, never the emptiness of stderr; absent is not false — an unknown remote read never exits 0; NO PIN, NO DELETE (`ports/pinned-tips.ts`); a failed pin deletes nothing. Exit 0 is the only code that prints a ref. The board's release button and the callers in `registryd-main.ts` and `revert-start.ts` do not use this bundle's text and stay untouched.

### Done when

The plan's slice line is the specification. Each test fails before the fix:

- `packages/board/test/unit/pinned-delete.test.ts`: (a) a pin that does not read back exits 3 and prints no ref — catches an entry that prints the ref `pin` returned without reading it. (b) a failed delete with the remote absent and the pin verified exits 0 and prints the ref — catches the 503-on-a-landed-push case. (c) a failed delete with the remote present exits 1 and prints the reason the port gave — catches the dropped cause. Add: a failed delete with the remote read unknown exits 1 and prints no ref.
- `test/reconcile/release-claim-only.test.mjs`: a copied scripts dir whose `board/plot-pinned-delete.mjs` is a stub that deletes `origin/<branch>` and exits 127 — `--release` prints no `pinned at` (this is the assertion a naive fix passes only by accident when the ref still exists, so delete the ref in the stub) and names exit 127. A stub that writes `error: failed to push` to stderr and exits 1 with the ref present — the output carries that text.

Plus: docs named in the plan — the module doc of `pinned-delete.ts` (exit codes and stdout), the comment above the case in `plot-dispatch.sh`, the `plot-dispatch.sh` row in `skills/plot/scripts/README.md` if it names the release output, and a check of `skills/plot-dispatch/SKILL.md` for a quoted `pinned at` line. Commit no built bundle (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test locally and restore the generated paths before pushing. Add a changeset with the description first and the `bumps:` block last (`plot-dispatch: patch`).

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` after committing and before each push, and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-dispatch.sh`: the removed re-fetch block pays for the added case arm. The gate counts commands, not lines — joining statements with `;` or `&&` is not a payment. It stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/board/src/server/entry/pinned-delete.ts`, its unit test, `packages/domain/src/ports/refs.ts` and `packages/domain/src/adapters/refs/refs-remote-git.ts` (the new read), `packages/domain/src/adapters/trees/trees-git.ts` (`deleteRemoteBranch` reason), the `--release` case in `skills/plot/scripts/plot-dispatch.sh`, `test/reconcile/release-claim-only.test.mjs`, the docs listed above, and one changeset. `Trees.deleteRemoteBranch` is shared with `loose-delete`: giving `failed` a reason must not change its callers' behaviour. Branches in flight on `plot-dispatch.sh` were not verified at dispatch; expect a textual conflict only near the `--release` block, and resolve it by keeping both sides.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
