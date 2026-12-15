# Local checks hold the domain coverage

> `Local checks` runs no coverage for `packages/domain`, so a slice agent pushes a change that misses the package's 100% threshold and learns it from CI's `checks` job, which costs a fixer round per PR; a check for a change under `packages/domain/src/` runs the related tests with coverage scoped to the changed files and fails where CI's threshold fails.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #4239
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-14, jwloka, plan-PR #4240 merged
- **Started:** 2026-12-14, Jan Wloka, `bug/local-checks-hold-the-domain-coverage`
- **Delivered:** 2026-12-14
- **Released:** 2026-12-15, v3.0.0

## Changelog

- `plot-local-checks.mjs` prints a coverage check for a change under `packages/domain/src/`. The check runs the tests related to the changed files and fails where CI's 100% threshold on the pure side of the domain package fails for those files.
- The check covers only the files that CI holds at 100%: `src/!(adapters)/**/*.ts` and `src/*.ts`. An adapter file keeps its package-wide floor, which only a full run reproduces.
- A new source file with no test fails the check at 0%.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The change adds one entry to the `Local checks` config key, one helper under `packages/domain/scripts/`, and a row in `skills/plot/scripts/README.md` only if the helper ships under `skills/plot/scripts/`. -->

## Motivation

Issue #4239 measures two slice PRs on 2026-12-14 that failed CI only on the domain coverage threshold: #4235 (`bug/sprints-read-the-plan-source`, statements 99.98%, branches 99.96%) and #4236 (`bug/slice-base-home-and-base`, four metrics at 99.97% to 99.99%). Each went red, waited for fleetd's fixer, and needed a second CI round and a second review. The fix commit `e3bd623f1` on `main` ("cover a Status section that ends the plan and a failed plan read") is one such round.

Verified on `origin/main` at `ac965efb7` on 2026-12-14:

- **`Local checks` measures no coverage.** The `packages/domain/**` entry runs `pnpm --filter @plot-pm/domain exec vitest related --run {changed}`, and the `packages/domain/src/**` entry runs `tsc --noEmit`. `CI suites` holds `pnpm --filter @plot-pm/domain exec vitest run --coverage`, which a fleet agent does not run and the controller gate refuses at a fleet desk.
- **CI's threshold is in `packages/domain/vitest.config.ts`.** The global floor is 90 lines, 77 branches, 84 functions, 89 statements. Two globs hold 100% on all four metrics: `src/!(adapters)/**/*.ts` and `src/*.ts`. Each adapter directory has its own floor.
- **The full run costs about 26 s to 28 s wall time** on this machine (three runs, 688 test files, 16 111 tests, load from other agents included). Both full runs ended red locally: one to four tests timed out at 5 s under load (`ports-real-state.test.ts`, `watch-fs.test.ts`), and vitest prints no coverage table where a test failed. A full run as a local check would therefore fail for reasons that are not coverage.
- **`vitest related --run --coverage` alone fails for the wrong reason.** On `src/rules/local-checks.ts` it runs 20 test files in 4 s to 7 s wall time, then fails because `all: true` counts every other file at 0%: the package reads 21% lines against the 90% global floor.
- **`--coverage.include=<path>` scopes it.** With `--coverage.include=src/rules/local-checks.ts` the same run exits 0 in 6 s. Probes with a throwaway file (removed afterwards): a file with one of two branches covered exits 1 and prints `Coverage for branches (50%) does not meet "src/!(adapters)/**/*.ts" threshold (100%)`; a new file with no test exits 1 at 0%, because `all: true` still counts it; repeating the flag selects several files.
- **`{changed}` cannot produce that flag.** `fill` in `packages/domain/src/rules/local-checks.ts` replaces the placeholder with the absolute changed paths joined by spaces, and the command has no way to put `--coverage.include=` before each. `coverage.changed` does not help: it selects files by a git ref, the local base is chosen by `localChecksBase` (default branch, a `sprint/*` branch, or the desk's recorded base), and the config cannot name it.

## Design

### Approach

- **`[decision-scoped-run]` The check runs `vitest related` with `--coverage` and one `--coverage.include` per changed file.** The related tests are the only tests that load a changed file, so a v8 reading of that file over them equals its reading over the full run. The cost is the related run: 4 s to 7 s for one file against 26 s to 28 s for the package. The worst case is bounded by the full run, because `related` selects at most every test file.
- **`[decision-helper]` A TypeScript helper builds the command's arguments.** `packages/domain/scripts/coverage-of-changed.ts` takes the absolute changed paths that `{changed}` fills in, keeps the existing files under `packages/domain/src/`, drops `src/index.ts` (the config excludes it) and every `src/adapters/` file, turns each remaining path into a package-relative `--coverage.include`, and runs `vitest related --run --coverage` with them. It prints one line naming the files it measures, or the reason it measures none, and exits 0 for none. It is a new file, so it is TypeScript run by Node's type stripping, as `check-js-allowlist.sh` requires, and its functions are arrows. A `package.json` script `test:coverage:changed` names it.
- **`[decision-adapters-stay-ci]` The check leaves `src/adapters/` to CI.** The adapter floors are per directory, and the global 90/77/84/89 floor is an aggregate over the package that a subset of files cannot reproduce: a changed adapter file at 80% lines passes CI and fails a scoped check. The 100% rule is the one that costs fixer rounds, and it holds only outside the adapters.
- **`[decision-local-checks-entry]` One `Local checks` entry selects the helper.** `packages/domain/src/** = pnpm --filter @plot-pm/domain run test:coverage:changed {changed}` joins the existing entries in the `Local checks` line of CLAUDE.md, and `./scripts/check-agents-md.sh --write` regenerates `AGENTS.md`. The slice changes the key and nothing else in CLAUDE.md. The existing `packages/domain/** = vitest related` entry stays: it covers a changed test file, which the new glob does not select.
- **`[decision-no-full-run]` The full run does not become a local check.** It costs 26 s to 28 s, selects no files by change, and fails on timeouts under load. `CI suites` keeps it as the authority, and the scoped check reports the same threshold for the files it names.
- **`[decision-test]` A contract test holds the check where an uncovered branch fails.** The test builds a fixture package in a private `TMPDIR` with a source file whose second branch no test reaches and a `vitest.config.ts` that holds the same 100% glob, runs the helper against the fixture's changed path, and asserts a non-zero exit that names the branch metric and the file; a second case covers both branches and asserts exit 0; a third case names a new file with no test and asserts exit 1. A fourth test reads the `Local checks` line of CLAUDE.md through `parseLocalChecks` and `localChecks` and asserts that a changed `packages/domain/src/rules/x.ts` selects a command naming `test:coverage:changed`, which fails before the entry exists.

### Open Questions

- [ ] `[question-ci-reruns]` CI's `checks` job also reads `Local checks` through `ciSelection`. Does the new entry run there too, and is the repeat acceptable beside the full coverage run in `CI suites`? Recommendation: confirm in the slice; the scoped run is at most a few seconds of the job and reads the same threshold.
- [ ] `[question-fixture-location]` Does the helper live in `packages/domain/scripts/` or `scripts/`? Recommendation: the package, because it reads the package's `vitest.config.ts`; the slice confirms that `scripts/tsconfig.node-ts.json` and `scripts/check-js-allowlist.sh` include the new path.
- [ ] `[question-adapter-floor]` Should the check also report an adapter file's own directory floor? Recommendation: no, until a measurement shows adapter floors costing fixer rounds; list the 2026-12-14 PRs as the baseline (both missed the 100% globs, neither an adapter floor).
- [ ] `[question-flaky-timeouts]` The full run's timeouts under load (`ports-real-state.test.ts`, `watch-fs.test.ts`) are a separate defect that the scoped run avoids. Does it warrant its own issue? Recommendation: file one if the scoped run's related set ever includes them.

## Slices

### The coverage check

- `bug/local-checks-hold-the-domain-coverage` — a change under `packages/domain/src/` makes `plot-local-checks.mjs` print a scoped coverage check that fails where CI's 100% threshold fails for the changed pure-side files <!-- builds: packages/domain/scripts/coverage-of-changed.ts and its package.json script, the `packages/domain/src/**` entry in the `Local checks` line of CLAUDE.md and the regenerated AGENTS.md --> <!-- tests: tests that fail before the change. test/reconcile/domain-coverage-check.test.ts: a fixture package with an uncovered branch makes the helper exit non-zero and name the branches metric and the file (fails before: the helper is missing); the same fixture with both branches covered exits 0; a new fixture file with no test exits non-zero; an adapter path, `src/index.ts` and a deleted path select nothing and exit 0 with a printed reason; several changed paths become several `--coverage.include` flags. test/reconcile/local-checks.test.ts: the CLAUDE.md `Local checks` line selects a command naming `test:coverage:changed` for a changed `packages/domain/src/rules/x.ts` and not for a changed `packages/domain/test/x.test.ts` (fails before: no entry) --> → TBD → #4242

## Notes

Created on 2026-12-14 from issue #4239. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the helper, the config entry and the two tests change together, and the entry without the helper names a script that does not exist.

The 26 s to 28 s full-run figure and the 4 s to 7 s related-run figure come from one machine under fleet load on 2026-12-14. The slice records its own measurement for a three-file change in the commit message.

**Docs to update:** the `Local checks` line in CLAUDE.md and the regenerated AGENTS.md; `skills/plot/scripts/README.md` only where the helper ships there.

**Proposed MoSCoW tier:** Should. The defect stalls work (two PRs lost a CI round and a review each on 2026-12-14) and loses nothing.
