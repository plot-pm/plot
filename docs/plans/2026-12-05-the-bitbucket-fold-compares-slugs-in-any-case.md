# The Bitbucket fold compares slugs in any case

> The Bitbucket `mergeable` fold accepts a `--repo` slug that differs from the clone's `origin` only in letter case, and its test for a non-OPEN row fails when `git` runs.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2551
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/the-bitbucket-fold-compares-slugs-in-any-case`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- On Bitbucket, `plot-host.sh pr-state` and `pr-list --rich` with `--repo` fold `mergeable` for a slug that differs from the clone's `origin` only in letter case, such as `Quatico/Repo` against `quatico/repo`, instead of answering `unknown` with a "wrong clone" reason.

<!-- Board impact: a Bitbucket row whose --repo slug differs in case shows a mergeable reading instead of unknown. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- **The fetch returns at once on main.** #2551's first MEDIUM, a watcher `sleep` that held the caller's output open for up to 10 s, is fixed by `c87e345e2` (2026-11-08): `bb_fetch_base_bounded` kills the watcher's process group (`skills/plot/scripts/plot-host.sh:2174`), and a test covers it.
- **Test (a) still passes on the defect.** `test/reconcile/bitbucket-mergeable.test.mjs:392-402` puts a `git` stub on `PATH` that writes "git must not run" and exits 1, then asserts only `code === 0` and `mergeable === 'unknown'`. Code that ran `git` for a MERGED row would print the same row and exit 0.
- **The slug compare is case-sensitive.** `bb_fold_mergeable` compares `[ "$localrepo" = "$wantrepo" ]` (`plot-host.sh:2208-2209`). `remoteSlug` keeps the URL's case, and Bitbucket workspace and repository slugs are case-insensitive. A `--repo` that differs in case reads `unknown` with a reason that names a wrong clone for the same repository.

## Design

### Approach

- The compare lowercases both slugs before the test. The reason text for a real mismatch is unchanged. `scripts/check-shell-lines.sh` ratchets shipped shell lines, so the change adds no line.
- Test (a) asserts that stderr holds no `git must not run`, so a `git` call for a non-OPEN row fails it.

### Open Questions

None.

## Slices

### Slug case

- `bug/the-bitbucket-fold-compares-slugs-in-any-case` — `bb_fold_mergeable` compares the `--repo` slug and the `origin` slug in lower case, and the non-OPEN test asserts that `git` did not run <!-- tests: bitbucket-mergeable.test.mjs cases that fail before the fix: pr-state --repo with the origin slug in upper case folds mergeable to clean for a cleanly merging branch; the MERGED-row test fails when the fold is changed to run git --version for every row --> → #3918

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, one tier below the triage's Should. The evidence argues lower: the finding the triage named (the fetch holding output for 10 s) is fixed on main, and what remains is a test gap and a LOW finding. One slice; it fits the week.

**Reshaped after checking main:** the triage's suggested plan `the-bitbucket-mergeable-fetch-returns-at-once` describes behaviour main already has. This plan carries #2551's remaining MEDIUM (the test) and its first LOW (the slug case). The LOW finding about `set -m` and a fetch that reads the terminal stays on the issue; it affects an interactive operator run only.
