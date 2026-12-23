## Implementation brief — a-claim-only-release-asks-the-pr-index (slice: Pinned delete)

- **Plan (canonical):** `docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/a-claim-release-pins-what-it-deletes` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Issue #3909. This is the second slice. The first slice, `bug/a-claim-only-release-asks-the-pr-index-v2` (PR #3991), owns the TypeScript decision and one `via=claim-only` word on the `summary:` line. This slice waits on nothing in it, but both edit `plot-dispatch.sh` and `skills/plot-dispatch/SKILL.md`: expect a textual conflict near the `summary:` line, and resolve it by keeping both additions.

### What to build

`plot-dispatch.sh --release` deletes the claim ref with a bare `git push -q origin --delete "$br"` (near `:1850`). The delete has no pin under `refs/plot/reaped/`, no lease, and sends stderr to `/dev/null`. Every failure prints the same line, `could not delete origin/$br — the claim still locks the slice` (near `:1854`). A commit pushed to the branch after the script's step-3 read is deleted with the claim, and nothing records its sha.

`loose-delete` already does this properly: `ports.pinnedTips.pin(branch, tip)` then `ports.trees.deleteRemoteBranch(branch, tip)` (`packages/fleet/src/shared/loose-delete-command.ts:116-120`), and `deleteRemoteBranch` runs `git push --force-with-lease=refs/heads/<branch>:<tip> origin --delete <branch>` (`packages/domain/src/adapters/trees/trees-git.ts:630-637`). The change reuses both ports for the release path:

1. **New bundle `skills/plot/scripts/board/plot-pinned-delete.mjs <branch> <sha>`**, built from a new `packages/board/src/server/entry/pinned-delete.ts`. It is a launcher over the ports, with no decision of its own: `pinnedTipsFile({ cwd: repoRoot })` pins `<sha>`, then `Trees.deleteRemoteBranch(branch, sha)` deletes. Exit codes: 0 deleted; 3 the pin did not land, nothing deleted; 4 the lease refused because `origin/<branch>` moved, nothing deleted; 1 any other failed delete. One stderr line per failing case, which the script forwards.
2. **Register the bundle the way `plot-loose-delete-command.mjs` is registered:** the build step in `packages/board/build.mjs` (near `:493-506`), `packages/board/src/contract/bundles.generated.ts` (near `:80`), the `-merge` line in `.gitattributes` (near `:64`), and a row in `skills/plot/scripts/README.md`. The bundle itself is generated output: commit no built bundle (`scripts/check-no-bundle-diff.sh`).
3. **`plot-dispatch.sh --release` reads the tip once**, from `refs/remotes/origin/$br`, right after the first fetch (near `:1670`). That sha is the one step 3 counts commits against and the one the lease checks. No second read between the fetch and the delete.
4. **The delete block calls the bundle.** A missing bundle refuses with `plot-dispatch: board/plot-pinned-delete.mjs is missing — refusing to delete origin/$br without a pin; run pnpm build:board.` and never falls back to `git push --delete`. Each exit code prints one true line: 3 prints `could not pin <sha> — nothing was deleted`; 4 prints `origin/$br moved since the read (<old> → <new>); nothing was deleted, and the manifests are already free`; only 1 keeps the existing re-fetch verification and its retry hint. 3 and 4 exit non-zero. On success the script prints `pinned at refs/plot/reaped/$br/<sha>; restore: git push origin refs/plot/reaped/$br/<sha>:refs/heads/$br`, and the `summary:` line gains `pin=<ref>`.

Read the plan for the rest; it is canonical and this is orientation.

### Settled decisions — do not re-derive them

**Bundle, not shell.** The pin writes `.plot/state/reaped.tsv` and a ref through `PinnedTips`; reimplementing that in bash is a second writer of the log that the reap's prune (`reap.ts:330`, 30 days) reads. The cost rule in `docs/shell-and-domain.md` allows a once-per-operator-command script to call a bundle (39 ms against 34 ms for bare `node`). A release runs once per desk, not once per agent per pass.

**No fallback to the bare delete.** A missing bundle refuses. A fallback would delete exactly the refs this slice exists to pin, silently, on the machine where the build is stale. The refusal names `pnpm build:board`.

**The lease closes the read-to-delete gap; step 3 still decides.** Step 3 refuses where a remote commit changes a file (near `:1782-1797`), so the ref this deletes holds only the claim commit at the time of the read. The lease stops a push that lands after that read. Do not add a second content check.

**Manifests are cleared before the delete, and that stays.** After a refused lease the ref still locks the slice, so nothing hands it out twice. Reversing the order would leave a ref with no manifest and no lock the other way round. Message 4 states this ("the manifests are already free") and must not promise a rollback.

**The pin's reach is one clone and one month.** The pin lives in the common git dir of the clone that ran the release. Only that machine restores it by name, and the reap's prune removes it after 30 days. State that in the `skills/plot-dispatch/SKILL.md` rows; do not claim recovery from another machine.

**Rules carried over:** read the exit code, never the emptiness of stderr; a failed pin deletes nothing (NO PIN, NO DELETE, `ports/pinned-tips.ts`); the board's release button and the callers in `registryd-main.ts` and `revert-start.ts` stay untouched.

### Done when

The plan's slice line is the specification. Tests, each failing before the fix:

- `test/reconcile/release-claim-only.test.mjs`: a release of a claim-only ref leaves `refs/plot/reaped/<branch>/<tip>` and a `reaped.tsv` row and prints the pin and its restore command; a commit pushed to `origin/<branch>` between the script's fetch and its delete (a `git` wrapper on `PATH` that pushes, then forwards the delete) keeps `origin/<branch>`, exits non-zero and prints the moved-tip line; a missing bundle keeps `origin/<branch>` and prints the missing-bundle line. The wrapper is what proves the lease: without it the test passes against a delete that never leased.
- `packages/board/test/unit/pinned-delete.test.ts`: a failed pin calls no `deleteRemoteBranch` and exits 3; a refused lease exits 4. The first assertion is what catches an implementation that deletes after a failed pin.
- Callers of `--release` in `test/reconcile/` need the bundle built; CI builds it before tests (`ci.yml:231`). Where a local test needs it, run `pnpm build:board`, and restore the generated paths before you push.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite and do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice adds lines to `plot-dispatch.sh`: pay for them in the same change by removing shell elsewhere in the file — the plan names the `--claim-only` comment near `:296-297` and the old delete block near `:1849-1859`. The gate counts commands, not lines, so joining statements with `;` or `&&`, or folding `fi` or `done` onto the previous line, is not a payment. It stores no number and has no override. Add a changeset (`plot` or `@plot-pm/board`) with the description first and the `bumps:` block last, `plan: docs/plans/2026-12-07-a-claim-only-release-asks-the-pr-index.md` inside it, bumping `plot-dispatch`; do not edit versions by hand. The new TypeScript is arrow functions with factual TSDoc. Docs: `skills/plot-dispatch/SKILL.md` rows near `:553-561` name the pin, the lease and the three failure lines; the `plot-dispatch.sh` row and a new `board/plot-pinned-delete.mjs` row in `skills/plot/scripts/README.md` (gate: `scripts/check-helper-table.sh`). Leave the index-refusal text at `SKILL.md:552` and the `CLAUDE.md` paragraph to the first slice.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (never `gh pr create`); it records `→ #<number>` in the plan. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the delete block, the tip read and the `pin=` summary word of `skills/plot/scripts/plot-dispatch.sh`, the new `packages/board/src/server/entry/pinned-delete.ts` and its test, the build registration above, `test/reconcile/release-claim-only.test.mjs`, the README rows and the `SKILL.md` rows near `:553-561`. It does not touch `packages/domain/src/workflows/dispatch-verbs.ts`, `rules/known-pr.ts` or `packages/fleet/src/shared/release-claim-reader.ts`: they belong to PR #3991. Other branches in flight were not checked at brief time; run `/plot-pulse` for collisions before editing `plot-dispatch.sh`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
