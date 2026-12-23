## Implementation brief — local-checks-hold-the-domain-coverage

- **Plan (canonical):** docs/plans/2026-12-14-local-checks-hold-the-domain-coverage.md on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4240 merged
- **Branch:** `bug/local-checks-hold-the-domain-coverage` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — Plot review app plus a person, per repo convention
- **Sprint:** plot-runs-what-is-installed (Should). One slice; nothing waits on it and it waits on nothing.

### What to build

Two slice PRs on 2026-12-14 (#4235, #4236) failed CI only on the domain package's 100% coverage threshold at 99.96% to 99.99%, and each cost a fixer round and a second review. `Local checks` never measures coverage for `packages/domain`, and a fleet agent cannot run the full `CI suites` coverage run (the controller gate refuses it at a fleet desk). The slice adds a scoped coverage check that fails where CI's threshold fails, for the changed pure-side files only.

Build four things:

1. `packages/domain/scripts/coverage-of-changed.ts`. It takes the absolute changed paths that `{changed}` fills in. It keeps existing files under `packages/domain/src/`, drops `src/index.ts` and every `src/adapters/` file, turns each remaining path into a package-relative `--coverage.include=<path>`, and runs `vitest related --run --coverage` with them. It prints one line naming the files it measures, or the reason it measures none, and exits 0 for none. TypeScript run by Node type stripping, functions are arrows (`CLAUDE.md`: the unit is the function; this is a new file).
2. A `package.json` script `test:coverage:changed` in `packages/domain` that runs the helper.
3. One entry in the `Local checks` line of `CLAUDE.md`: `packages/domain/src/** = pnpm --filter @plot-pm/domain run test:coverage:changed {changed}`. Change nothing else in CLAUDE.md. Then run `./scripts/check-agents-md.sh --write` to regenerate `AGENTS.md`.
4. The tests the plan names (see Done when).

### Settled decisions — do not re-derive

- **Scope with `--coverage.include`, one flag per changed file.** Plain `vitest related --run --coverage` fails for the wrong reason: `all: true` counts every other file at 0%, so the package reads 21% lines against the 90% global floor. Measured on `src/rules/local-checks.ts`: with `--coverage.include=src/rules/local-checks.ts` the run exits 0 in 6 s; a file with one of two branches covered exits 1 with `Coverage for branches (50%) does not meet "src/!(adapters)/**/*.ts" threshold (100%)`; a new file with no test exits 1 at 0%; repeating the flag selects several files.
- **`{changed}` cannot produce the flag.** `fill` in `packages/domain/src/rules/local-checks.ts` joins the paths with spaces and has no per-path prefix. That is why a helper exists. `coverage.changed` is not an alternative: it selects by a git ref, and the base comes from `localChecksBase`, which the config cannot name.
- **No full run as a local check.** It costs 26 s to 28 s, selects nothing by change, and failed locally on 5 s timeouts under load (`ports-real-state.test.ts`, `watch-fs.test.ts`); vitest prints no coverage table when a test fails. `CI suites` keeps the full run as the authority.
- **Adapters stay with CI.** Adapter floors are per directory and the global 90/77/84/89 floor is a package aggregate that a subset of files cannot reproduce: a changed adapter file at 80% lines passes CI and fails a scoped check. Only the 100% globs (`src/!(adapters)/**/*.ts`, `src/*.ts`) cost fixer rounds. Do not report an adapter directory floor.
- **Keep the `packages/domain/** = vitest related` entry.** It covers a changed test file, which the new `src/**` glob does not select.
- Carried-over rules: read the exit code, never the emptiness of stdout; a path that does not exist (deleted file) selects nothing and says so, and is not an error.

### Open questions to settle in the slice

- `[question-ci-reruns]` CI's `checks` job reads `Local checks` through `ciSelection`. Confirm whether the new entry runs there too. Expected: yes, at a few seconds. Record the answer in the PR body.
- `[question-fixture-location]` The helper lives in `packages/domain/scripts/`. `scripts/tsconfig.node-ts.json` `include` names `../packages/domain/corpus/...` files one by one and does not match `packages/domain/scripts/*.ts`, so add the path there, or the helper is not typechecked under `strict`. Then confirm `scripts/check-js-allowlist.sh` (it reads that list through `node scripts/convert-js.ts --list`) and `pnpm run typecheck` accept it. Check also that `packages/domain/tsconfig.json` does not pull the new file in under rules it fails.
- Flaky timeouts in the full run are a separate defect. File an issue only if the scoped related set ever includes those two tests.

### Done when

The plan's `## Done when` list is the specification (the plan carries it in the Slices `tests:` annotation and Changelog). The assertions that exist because a naive implementation would pass without them:

- `test/reconcile/domain-coverage-check.test.ts`, fixture package in a private `TMPDIR` with a `vitest.config.ts` holding the same 100% glob:
  - source file whose second branch no test reaches: the helper exits non-zero and names the `branches` metric and the file. This catches an implementation that runs `--coverage` without `--coverage.include`, or one that discards the threshold exit code.
  - the same fixture with both branches covered: exit 0. This catches a helper that always fails.
  - a new fixture file with no test: exit non-zero. This catches a run that measures only files a test imported (`all: true` is the reason it counts at 0%).
  - an adapter path, `src/index.ts` and a deleted path select nothing, exit 0, and print the reason. This catches a helper that passes a missing path to vitest.
  - several changed paths become several `--coverage.include` flags. This catches one flag holding a joined string.
- `test/reconcile/local-checks.test.ts`: read the `Local checks` line of CLAUDE.md through `parseLocalChecks` and `localChecks`. A changed `packages/domain/src/rules/x.ts` selects a command naming `test:coverage:changed`; a changed `packages/domain/test/x.test.ts` does not. This fails before the entry exists.
- Keep `test/reconcile/local-checks-coverage-gate.test.ts` green: it reads the same `Local checks` line.

Plus the gates:

- Run before each push: `node skills/plot/scripts/board/plot-local-checks.mjs`, and run what it prints. The suites in the `CI suites` key run in CI; a failure there comes back as a correction. Do not run a full suite and do not run `test:e2e`.
- The slice touches no `.sh` file under `skills/`, so `scripts/check-shell-lines.sh` does not bind it. If that changes, pay for growth in the same change.
- Add a changeset (`'plot'` package, `patch`; description first, `bumps:` block last, optional `plan:` line) unless the change touches no shipped file. `./scripts/check-changeset-packages.sh` checks it.
- Commit no generated bundle (`scripts/check-no-bundle-diff.sh`).
- Record in the commit message your own measurement of the scoped run for a three-file change (wall time against the full run).
- `skills/plot/scripts/README.md` gets a row only if the helper ships under `skills/plot/scripts/`. It does not, so none.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/scripts/coverage-of-changed.ts`, `packages/domain/package.json` (scripts only), the `Local checks` line in `CLAUDE.md` and the regenerated `AGENTS.md`, `scripts/tsconfig.node-ts.json` (one include path), the two test files above, and one changeset.

In flight on other branches, verified at dispatch: `bug/sprints-read-the-plan-source` and `bug/slice-base-pr-and-records` (both touch plan and sprint reading, not `Local checks`; if either rebases over the `Local checks` line in CLAUDE.md, resolve it by keeping both entries), plus two `bug/main-repair-*` branches. Do not touch `packages/domain/vitest.config.ts` thresholds.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
