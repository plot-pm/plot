## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Type: contract tests a)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/type-contract-tests-a` (base: the integration base `sprint/plot-runs-as-typescript`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`, opened with `plot-open-pr.sh`. Never a PR into `main`: the one PR into `main` opens only at Close.
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`. The plan intends a person to read the declarations of each typing slice before it merges into the base, because a `{}` or `unknown` annotation passes the gate and only review catches it.
- **Order:** Prepare (#4200), Specifiers (#4207) and Convert (#4215) are merged. This slice runs in parallel with `infra/bundles-target-node-22`, `infra/type-tools-corpus-and-shipped-scripts`, `infra/type-package-and-e2e-tests` and `infra/type-contract-tests-b` to `-d`. `infra/typed-js-closed` waits on all of them.

### Base

`origin/sprint/plot-runs-as-typescript` exists (tip `d1127afe2`, the merge of #4215), so cut the branch from it and target it. If a dispatch reads the base as `main`, stop and report: a slice's base derives from where the plan file lives, and a plan that `main` holds reads as a `main` base.

### What to build

Remove 45 files of `test/reconcile` from the `exclude` array of `scripts/tsconfig.node-ts.json` by making them typecheck with zero errors under `strict`, and keep every test in them passing. Measured on `d1127afe2` on 2026-12-13, by taking all 187 `test/reconcile` entries out of the array and running `tsc -p` over the rest: **2,908 errors in 186 files** (one entry, `app-key-path.test.ts`, reads zero). This slice owns the 45 files below, **727 errors**. Re-measure at the start: the count drifts as `main` edits these files.

The 45 files, with their errors now: `host.test.ts`, `bitbucket-build-statuses.test.ts`, `approve.test.ts`, `main-checkout-gate.test.ts`, `boardprobe.test.ts`, `scan-index.test.ts`, `budget.test.ts`, `fleetrefplans.test.ts`, `fixed-answers-once.test.ts`, `gate.test.ts`, `scan-double-link.test.ts`, `owned-run.test.ts`, `cross-host-pr-reference.test.ts`, `worker-wrapper.test.ts`, `fleet-commit-slices.test.ts`, `scan-walk-domain.test.ts`, `scan-unread-heading-items.test.ts`, `agent-settings.test.ts`, `fleetlisting.test.ts`, `approve-batch.test.ts`, `board.test.ts`, `local-checks.test.ts`, `init-stack.test.ts`, `controller-gate.test.ts`, `reap-merged-pr.test.ts`, `scan-release-unbooked.test.ts`, `launch-resolution.test.ts`, `scan-design-spike-merged.test.ts`, `agent-settings-prompt.test.ts`, `brief-book-entry.test.ts`, `fleet-cap-raise.test.ts`, `merger-token-check.test.ts`, `release.test.ts`, `undeliver-two-format-scan.test.ts`, `desk-finding.test.ts`, `needs-design-entry.test.ts`, `reconcile-released-labels.test.ts`, `state-branch-delete-paths.test.ts`, `approve-record-outside-comments.test.ts`, `config.test.ts`, `feature-shapes-skill.test.ts`, `impl-status-dialects.test.ts`, `loop-prompt-launch.test.ts`, `reap-detached-desk.test.ts`, `skill-script-paths-gate.test.ts`, `app-key-path.test.ts`.

Error families in these 45 files: `TS2322` 162, `TS2339` 120, `TS2345` 110, `TS18046` 99, `TS2554` 39, `TS7031` 36, `TS2769` 31, `TS18047` 27, `TS7053` 24, `TS2531` 19. `host.test.ts` alone holds 325 of the 727 errors.

`app-key-path.test.ts` reads zero errors and still sits in the array. It belongs to list b, which deletes its entry: leave it alone.

The plan's recipes apply: annotate a `let x = null` declaration and guard at use for `TS18046`; mark trailing parameters optional where the body already checks them for `TS2554`; give a string-indexed object a `Record<string, T>` type for `TS7053`; one shared `errorMessage(e: unknown)` helper for a `catch (e)`, not inline casts. For `TS7031` (an untyped destructured parameter) name the shape once as a `type` and reuse it across the file.

**Type a test's fixtures by what the code under test returns, not by what the test happens to pass.** A parsed JSON answer, a spawn result and a sandbox repo handle each get a narrow `type` named for what it is. Do not type one `{}`, a bare `unknown`, or `Record<string, any>`, and do not widen a helper's return type so a test compiles. Where two of your files build the same fixture shape, share one type from a helper in `test/reconcile` that you own; do not edit a helper another slice owns (see Scope guard).

### Settled decisions — do not re-derive

- **The four lists are balanced by error count, and the plan's claim that `scan.test` is the sole member of one list is wrong.** Measured 2026-12-13: a greedy split of the 187 entries into four lists by descending error count gives 727, 727, 727 and 727 errors; sorted by count descending and by name for ties, each file goes to the list with the fewest errors so far, the lowest letter first on a tie, and the zero-error file lands in list b. `scan.test.ts` (251) lands beside `sprintrelease.test.ts` (61) and others in list b; `host.test.ts` (325) is in this list. The plan's "2,749 over four" was measured on 2026-12-08 and the total is now 2,908. **This list is fixed by the file names above, not by a rule:** do not move a file to another list and do not take one from another. A file `main` adds to `test/reconcile` after this brief is born `.ts` and typed, so it is in no list.
- **`.ts`, not `.mts`, and relative imports name the `.ts` file.** `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier in a `.ts` file.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `scripts/check-js-allowlist.sh` refuses them by grep in every file the tsconfig includes. The count is zero, not a ratchet. An annotation that only silences an error passes the grep, so do not write one.
- **Do not add a wildcard `declare module '*.mjs'`.** It types every import `any` and makes the green count meaningless. A `TS2307` for an untyped bundle gets an ambient declaration of its own, and a shared one goes in a file this slice owns.
- **Adding types to an existing `function` declaration is passing through: it stays a declaration.** A function whose body you rewrite becomes an arrow. No gate enforces this outside `packages/domain/src/`, so a reviewer applies the unit-is-the-function test.
- **The bundles under `skills/plot/scripts/board/` are generated and never committed** (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR and `main` rebuilds them after the merge.
- **The ratchet is one shared file.** Each typing slice edits only its own entries of the `exclude` array, so merge conflicts there are line-local. Delete an entry only when its file reads zero errors, and keep the array sorted as you found it.
- **A typing commit changes no behaviour.** An assertion keeps its meaning. If a type forces you to see that a test asserts the wrong thing, report it in the PR body and leave the assertion as it is.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; a function you write is an arrow.

### Done when

The plan's slice line is the specification: the files of this list typecheck with zero errors and leave the exclude array, and their tests pass. Lifted assertions, each with what a naive implementation would miss:

- **`pnpm typecheck` reports 0 errors**, and the exclude array holds none of the 45 paths (`git grep -n 'test/reconcile/' -- scripts/tsconfig.node-ts.json` shows only files this slice does not own). Catches a file that is typed but still excluded, and one removed from the array that is still red.
- **`pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, `pnpm run typecheck` in the board and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` stay at 0.** A test in `test/reconcile` is also imported by typed package tests, so a changed export can turn a package typecheck red.
- **The 45 tests pass on Node 26, run by name.** Run `node --test` over exactly the 45 files of the list, and over nothing else. **Do not run `test/reconcile` in full** (53 concurrent processes were measured on 2026-08-31). Compare each file's pass and fail counts with the base commit: a typing edit that changes a count changed behaviour. `host.test.ts` (325 errors) and the `scan-*` tests are the largest; run them one at a time.
- **No test is skipped or weakened to reach zero.** `git diff` over the 45 files shows no `.skip`, `.todo` or deleted `assert`, and the count of `assert` and `test(` calls per file is the same before and after. Catches the cheapest way to a green typecheck.
- **No new top-level `any`-equivalent.** `git diff` adds no `: {}`, no `as unknown as`, and no `Record<string, any>`. Where one is unavoidable, name the line and the reason in the PR body.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. The suites in the `CI suites` key run in the slice PR's CI, and a failure there comes back as a correction. **Do not run `test:e2e` locally.** Run `scripts/check-shell-lines.sh pr`: this slice touches no `.sh` file, so it adds no lines. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) that says the contract tests of this list are typed.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. The PR targets `sprint/plot-runs-as-typescript`. In the PR body, state the base, the error count before and after, the pass counts of the 45 tests before and after, and each declaration you wrote that is wider than the value it types, with the reason. Push the first real commit as soon as it exists, and merge `origin/sprint/plot-runs-as-typescript` before the PR opens and when it reports a conflict.

### Scope guard

This branch owns the 45 files above and their entries in the `exclude` array of `scripts/tsconfig.node-ts.json`, plus any shared type file you add under `test/reconcile` for these 46 files, plus the changeset.

It does not own:

- `infra/type-contract-tests-b`, `-c` and `-d`: every other `test/reconcile` file, including the helper `approve-sandbox.ts` (list c) and `scan.test.ts`, `fleetctl.test.ts` and `host-commit-status.test.ts`. If a test of this list needs a changed type in one of those files, stop and report; do not edit it. The helpers already typed (`helpers.ts`, `own-process.ts`) are done: do not change their exported types.
- `infra/type-tools-corpus-and-shipped-scripts`: `scripts/`, `packages/domain/corpus`, the build tools and the 9 shipped scripts. `corpus-pin-shared-repo.test.ts` and `bitbucket-build-statuses.test.ts` are contract tests, not corpus recorders, and `bitbucket-build-statuses.test.ts` is in this list.
- `infra/bundles-target-node-22`: the esbuild `target`, the launcher version check, the Node 22.18 job.
- `infra/type-package-and-e2e-tests`: `packages/*/test` and `test/e2e`.
- `infra/typed-js-closed`: the empty array, the docs and the `.mjs` half of every dual glob.
- Anything under `skills/plot/scripts/board/`, `packages/*/src` and the `.tsx` files.

Verified at dispatch on `origin/main` `c506cc1be` and `origin/sprint/plot-runs-as-typescript` `d1127afe2`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
