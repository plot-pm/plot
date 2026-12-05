## Implementation brief — the-bitbucket-fold-compares-slugs-in-any-case

- **Plan (canonical):** `docs/plans/2026-12-05-the-bitbucket-fold-compares-slugs-in-any-case.md` on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/the-bitbucket-fold-compares-slugs-in-any-case` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** PR review through the declared review channel (`Review: pr`)

This is the only slice of the plan. No other slice waits on it or blocks it.

### What to build

On Bitbucket, `plot-host.sh pr-state` and `pr-list --rich` with `--repo` read `mergeable` as `unknown` when the `--repo` slug differs from the clone's `origin` slug only in letter case (`Quatico/Repo` against `quatico/repo`). The reason text then names a wrong clone for the same repository. Bitbucket workspace and repository slugs are case-insensitive, and `remoteSlug` keeps the URL's case, so the compare must fold case.

Two changes, both small:

1. In `bb_fold_mergeable` (`skills/plot/scripts/plot-host.sh`, near line 2209), compare `$localrepo` and `$wantrepo` after lowercasing both. The reason text for a real mismatch stays as it is, and keeps the original case of both slugs.
2. In `test/reconcile/bitbucket-mergeable.test.mjs` (the MERGED-row test, near line 392), assert that stderr holds no `git must not run`. The `git` stub on `PATH` writes that text and exits 1. The test today asserts only `code === 0` and `mergeable === 'unknown'`, so code that ran `git` for a MERGED row would pass it. Add a test where `pr-state --repo` carries the `origin` slug in upper case against a cleanly merging branch, and assert `mergeable === 'clean'`.

The plan is canonical. This brief is orientation.

### Settled decisions — do not re-derive them

**Lowercase with `tr`, not `${var,,}`.** `scripts/check-bash32-syntax.sh` refuses bash 4 expansions, and macOS ships bash 3.2. Use `tr '[:upper:]' '[:lower:]'` on both slugs in the existing test, on the same line.

**The change adds no shell line.** `scripts/check-shell-lines.sh` ratchets the shipped shell against its merge base and counts commands. Inline the lowercase into the existing `[ ... ] || { ... }` line. Do not split it into extra statements, and do not join statements with `;` or `&&` to hide growth: the gate counts commands and has no override. If you cannot hold the line count, stop and report.

**The fetch-holds-output half of #2551 is already fixed.** `c87e345e2` (2026-11-08) made `bb_fetch_base_bounded` kill the watcher's process group (`plot-host.sh:2174`), and a test covers it. Do not touch the fetch. The `set -m` finding stays on the issue.

**Do not move the slug compare into the domain.** The compare sits in the shell fold. Moving it is a larger change than the plan names.

**Rules carried over:** absent is not false. An unreadable `origin` slug (`localrepo` empty) still reads `unknown`, never a match, so a lowercase compare of two empty strings must not pass. Keep the empty-`wantrepo` path as it is: the compare runs only when `--repo` is set. Read exit codes, not emptiness.

### Done when

The plan's `## Done when` list is the specification. The plan's slice line names two tests that must fail before the fix:

- `pr-state --repo` with the `origin` slug in upper case folds `mergeable` to `clean` for a cleanly merging branch. It fails today, because the compare is case-sensitive and the row reads `unknown`.
- The MERGED-row test fails when the fold is changed to run `git --version` for every row. It fails only with the new stderr assertion, so check it by making that temporary change, seeing the test fail, and reverting it.

Also keep the real-mismatch test green: a `--repo` naming a different repository still reads `unknown` with the wrong-clone reason.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-host.sh`, so any growth is paid for in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate stores no number and has no override.

Add a changeset in `.changeset/` for package `plot` (patch), description first and the `bumps:` block last, with `plan: docs/plans/2026-12-05-the-bitbucket-fold-compares-slugs-in-any-case.md` inside the block. Edit no version by hand. `plot-host.sh` is a script under `skills/plot/scripts/`, so `bumps:` names `plot: patch`. Run `./scripts/check-changeset-packages.sh`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Where a project board is configured, set the PR to "Ready" with `plot-update-board.sh`; skip it otherwise.

### Scope guard

This branch owns `skills/plot/scripts/plot-host.sh` (the `bb_fold_mergeable` compare only), `test/reconcile/bitbucket-mergeable.test.mjs` and one changeset file. It touches no plan file, no sprint file and no generated board bundle (`scripts/check-no-bundle-diff.sh` refuses a bundle diff). No other branch of this plan is in flight. Other plans may touch `plot-host.sh`; a conflict there is resolved by a merge from `origin/main`, never by resolving it in favour of either side blindly.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
