## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Type: package and e2e tests)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/type-package-and-e2e-tests` (base: the integration base `sprint/plot-runs-as-typescript`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`, opened with `plot-open-pr.sh`. Never a PR into `main`: the one PR into `main` opens only at Close.
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`. The plan intends a person to read the declarations of each typing slice before it merges into the base, because a `{}` or `unknown` annotation passes the gate and only review catches it.
- **Order:** Prepare (#4200), Specifiers (#4207) and Convert (#4215) are merged. This slice runs in parallel with `infra/bundles-target-node-22`, `infra/type-tools-corpus-and-shipped-scripts` and the four `infra/type-contract-tests-*` slices. `infra/typed-js-closed` waits on all of them.

### Base

`origin/sprint/plot-runs-as-typescript` exists (tip `d1127afe2`, the merge of #4215), so cut the branch from it and target it. If a dispatch reads the base as `main`, stop and report: a slice's base derives from where the plan file lives, and a plan that `main` holds reads as a `main` base.

### What to build

Remove 46 files from the `exclude` array of `scripts/tsconfig.node-ts.json` by making them typecheck with zero errors under `strict`. Measured on `d1127afe2` on 2026-12-13, by taking those 46 entries out of the array and running `tsc -p` over the rest: **959 errors in 46 files.** The plan's group figures (870 + 54 + 46 = 970) were measured on 2026-12-08 and have drifted, so use this table and re-measure at the start.

| Group | Files | Errors now | Plan, 2026-12-08 |
|---|---|---|---|
| Board tests, `packages/board/test/` | 34 | 866 | 870 |
| Fleet tests, `packages/fleet/test/` | 5 | 45 | 54 |
| e2e, `test/e2e/` | 11 | 47 | 46 |
| Domain tests | 0 | 0 | not named |

The 959 count includes one error in `packages/board/vendored-helpers.ts` (line 15, `TS2345`: `PathLike` is not assignable to `string`) that `vendored-helpers.test.ts` pulls in. That file belongs to `infra/type-tools-corpus-and-shipped-scripts`: leave it, and expect that slice to clear it. The 958 errors in this slice's own files are the target. No domain test file is in the array (`packages/domain/test` already typechecks), so the plan's "domain tests" needs no work here: say so in the PR body.

Largest files: `board/test/release` (92), `board` (69), `plan-source` (64), `dispatch` (63), `approve` (63), `fleet-settings` (58), `port` (53), `approve-in-session` (47), `agent-panel` (40), `write-gate` (33), `worker-log` (29), `discovery` (29), `fleet/test/census/census-gate` (27). Every other file has 20 errors or fewer.

Error families over the 959: `TS18046` 552, `TS2339` 152, `TS2554` 142, `TS2345` 41, `TS2353` 35, `TS7031` 9, `TS2571` 7. The plan's recipes apply:

- **`TS18046` ("`x` is of type `unknown`")** has three causes. A `let server = null` that the tool typed from its first assignment: annotate the declaration (`let server: Server | null = null`) and guard at use, or write `server!` only where the test has just assigned it. A `catch (e)`: annotate and narrow with one shared `errorMessage(e: unknown)` helper, not inline casts. A `JSON.parse` result: a narrow `type` per fixture, named for what the fixture holds. The first cause is judgment and clears dozens of errors per declaration, so read the declaration before you fix its uses.
- **`TS2554` ("expected 2 arguments, got 1")**: the tool inferred helper parameters as required that callers omit. Mark the trailing parameters optional where the body already checks them.
- **`TS2339` and `TS2353`**: the tool inferred `never[]`, `{}` or `null` from an initial value and a later assignment disagrees. The fix is the declaration's type.
- **`TS7053`** (indexing `{}` by string): give the object a `Record<string, T>` type.

Before you type a file, look for the shared helper: `packages/board/test/helpers.ts` (16 errors) and `packages/board/test/fixtures/sdk-standin.ts` are imported by many tests, so typing them first removes the errors in their importers. Type a helper by what its callers pass, not by the single call that made the tool infer a type.

**The e2e files are verified only by CI.** `test:e2e` dispatches real workers into sandbox repositories and starves the machine (53 concurrent `node --test` processes, measured 2026-08-31). Do not run it. Type the 11 files so that `tsc` reports zero errors, keep every edit to annotations, `type` declarations and narrowing guards that preserve the old branch, and say in the PR body that e2e is unverified until CI runs.

### Settled decisions — do not re-derive

- **`.ts`, not `.mts`, and relative imports name the `.ts` file.** Max chose "ext ts" and "specifiers in". `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier in a `.ts` file.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `scripts/check-js-allowlist.sh` refuses them by grep in every file the tsconfig includes. The count is zero, not a ratchet. A `{}` or `unknown` annotation that only silences an error passes the grep, so do not write one.
- **Do not add a wildcard `declare module '*.mjs'`.** It types every import `any` and makes the green count meaningless. A `TS2307` for an untyped bundle gets an ambient declaration of its own.
- **Adding types to an existing `function` declaration is passing through: it stays a declaration.** A function whose body you rewrite becomes an arrow, and a new helper you write is an arrow. No gate enforces this outside `packages/domain/src/`, so a reviewer applies the unit-is-the-function test.
- **The bundles under `skills/plot/scripts/board/` are generated and never committed** (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR and `main` rebuilds them after the merge. Run `pnpm build:board` only to test; restore the generated paths before you push.
- **The ratchet is one shared file.** Each typing slice edits only its own entries of the `exclude` array, so merge conflicts there are line-local. Delete an entry only when its file reads zero errors, and keep the array sorted as you found it.
- **A typing commit changes no behaviour.** The tests are the specification of what they test. A test that passes before and fails after a typing edit means the edit changed a runtime expression: undo it.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty.

### Done when

The plan's slice line is the specification: the board, fleet and e2e files typecheck with zero errors, `pnpm test:board` passes, and e2e is verified only by CI. Lifted assertions, each with what a naive implementation would miss:

- **`pnpm typecheck` reports 0 errors**, and the exclude array holds none of the 46 paths (`git grep -nE 'packages/(board|fleet|domain)/test|test/e2e' -- scripts/tsconfig.node-ts.json` returns nothing). Catches a file that is typed but still excluded, and one removed from the array that is still red.
- **The package typechecks stay at 0:** `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, `pnpm run typecheck` in the board and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .`. Some tests are named in a package's own `include` as well as in the node-ts config, so a changed annotation can turn a package typecheck red.
- **`pnpm test:board` passes** (it rebuilds the board artifact and runs the board, vitest and fleet tests). Catches a typing edit that changed what a test does. Run it once before the PR opens; it is the slice's one full local suite, and it is bounded at 1200 s.
- **Bundle comparison, 92 of 92.** Typing tests touches no build input, so this should hold without work, but a shared helper that a build tool imports would break it. Set `minify: false` in `packages/board/build.ts` and `packages/fleet/build.ts` as a local edit, run `pnpm run build:board` on the base commit, `(cd skills/plot/scripts/board && shasum -a 256 *) > base.sha`, rebuild after your edits, write `after.sha`, then `cmp base.sha after.sha`. Restore both `minify` lines before you commit.
- **A test file that spawns a shipped script or a bundle still finds it.** A typing commit renames nothing, so a path that names `.mjs` or `.ts` stays as it is. A changed path string is a behaviour change.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. The suites in the `CI suites` key run in the slice PR's CI, and a failure there comes back as a correction. **Do not run `test:e2e` locally,** and do not run `test/reconcile` in full. Run `scripts/check-shell-lines.sh pr`: this slice touches no `.sh` file, so it adds no lines. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) that says the board, fleet and e2e tests are typed.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. The PR targets `sprint/plot-runs-as-typescript`. In the PR body, state the base, the error count before and after for each group, the `pnpm test:board` result, that e2e is unverified until CI runs, and each declaration you wrote that is wider than the value it types, with the reason. Push the first real commit as soon as it exists, and merge `origin/sprint/plot-runs-as-typescript` before the PR opens and when it reports a conflict.

### Scope guard

This branch owns the 46 files in `packages/board/test/`, `packages/fleet/test/` and `test/e2e/` that sit in the `exclude` array, their 46 entries there, any shared type helper or ambient declaration the typing needs, and the changeset. It does not own `packages/board/vendored-helpers.ts`, the build tools, the corpus recorders, `scripts/` and the nine shipped scripts (`infra/type-tools-corpus-and-shipped-scripts`), or any `test/reconcile` file (`infra/type-contract-tests-a` to `d`). `infra/bundles-target-node-22` edits `ci.yml`, the build `target` and the launchers: do not touch them. A test helper that `test/reconcile` files also import, such as `own-process` and `rm-tree`, is typed already by Convert: change its signature only where a test in this slice needs it, and report the change in the PR body so the contract-test slices see it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
