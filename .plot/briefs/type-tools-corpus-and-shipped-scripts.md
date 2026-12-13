## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Type: tools, corpus, shipped scripts)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/type-tools-corpus-and-shipped-scripts` (base: the integration base `sprint/plot-runs-as-typescript`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`, opened with `plot-open-pr.sh`. Never a PR into `main`: the one PR into `main` opens only at Close.
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`. The plan intends a person to read the declarations of each typing slice before it merges into the base, because a `{}` or `unknown` annotation passes the gate and only review catches it.
- **Order:** Prepare (#4200), Specifiers (#4207) and Convert (#4215) are merged. This slice runs in parallel with `infra/bundles-target-node-22`, `infra/type-package-and-e2e-tests` and the four `infra/type-contract-tests-*` slices. `infra/typed-js-closed` waits on all of them.

### Base

`origin/sprint/plot-runs-as-typescript` exists (tip `d1127afe2`, the merge of #4215), so cut the branch from it and target it. If a dispatch reads the base as `main`, stop and report: the plan's own open mechanism is that a slice's base derives from where the plan file lives, and a plan that `main` holds reads as a `main` base.

### What to build

Remove 25 files from the `exclude` array of `scripts/tsconfig.node-ts.json` by making them typecheck with zero errors under `strict`. Measured on `d1127afe2` on 2026-12-13, by taking those 25 entries out of the array and running `tsc -p` over the rest: **394 errors in 25 files.** The plan's group figures (78 + 167 + 190 + 49 = 484) were measured on 2026-12-08 and have drifted, so use this table and re-measure at the start.

| Group | Files | Errors now | Plan, 2026-12-08 |
|---|---|---|---|
| Build tools | `packages/board/build.ts` (102), `packages/fleet/build.ts` (1), `packages/board/vendored-helpers.ts` (1) | 104 | 190 |
| Corpus | `record-jira-issue-reads` (38), `record-jenkins-reads` (38), `record-github-issues-runs` (32), `record-github-pr-listing` (25), `record-bb-ledger` (14), `record-bitbucket-pr-listing` (10), `jenkins-listing` (10), all under `packages/domain/corpus/` | 167 | 167 |
| Repo tools | `scripts/count-fleet-turns.ts` (53), `measure-tick` (7), `check-state-inventory` (7), `measure-pass` (5), `check-registry-not-leaked` (3), `measure-gates` (2), `count-master-diagnosis` (1) | 78 | 78 |
| Shipped scripts | `plot-detached-run` (21), `plot-github-app` (8), `plot-bitbucket-commit-status` (7), `plot-quiet-stretch` (3), `plot-push-lock` (3), `plot-push-writer-app` (2), `plot-review-writer` (1), `plot-merger-token` (0), `plot-commit-status` (0), all under `skills/plot/scripts/` | 45 | 49 |

`plot-merger-token.ts` and `plot-commit-status.ts` read zero errors and still sit in the array: delete their entries. Error families, by count over these 25 files: `TS2554` 117, `TS18046` 62, `TS2339` 57, `TS2345` 48, `TS7053` 29, `TS18048` 16, `TS2769` 11, `TS2531` 10. The plan's recipes apply: annotate a `let x = null` declaration and guard at use for `TS18046`; mark trailing parameters optional where the body already checks them for `TS2554`; give a string-indexed object a `Record<string, T>` type for `TS7053`; one shared `errorMessage(e: unknown)` helper for a `catch (e)`, not inline casts.

**The corpus recorders need the real response types.** They shape host answers (GitHub, Bitbucket, Jira, Jenkins). Write a narrow `type` per recorded response, named for what the host returns. That type is the recorder's documentation. Do not type a response `{}`, `unknown` without a narrowing, or `Record<string, any>`.

**The shipped scripts are review of the code that runs on adopter machines.** They have no npm dependency and run on Node 22.18 and up. Type them without adding an import that Node 22.18 cannot strip: no enum, no namespace, no parameter property (`erasableSyntaxOnly` refuses them, and `tsc` reports it), and `import type` for a type-only import (`verbatimModuleSyntax`). Read each script's behaviour before you change it. A typing commit changes no behaviour.

### Settled decisions — do not re-derive

- **`.ts`, not `.mts`, and relative imports name the `.ts` file.** Max chose "ext ts" and "specifiers in". `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier in a `.ts` file.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `scripts/check-js-allowlist.sh` refuses them by grep in every file the tsconfig includes. The count is zero, not a ratchet. A `{}` or `unknown` annotation that only silences an error passes the grep, so do not write one.
- **Do not add a wildcard `declare module '*.mjs'`.** It types every import `any` and makes the green count meaningless. A `TS2307` for an untyped bundle gets an ambient declaration of its own.
- **Adding types to an existing `function` declaration is passing through: it stays a declaration.** A function whose body you rewrite becomes an arrow. No gate enforces this outside `packages/domain/src/`, so a reviewer applies the unit-is-the-function test.
- **The bundles under `skills/plot/scripts/board/` are generated and never committed** (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR and `main` rebuilds them after the merge. Run `pnpm build:board` only to test; restore the generated paths before you push.
- **The ratchet is one shared file.** Each typing slice edits only its own entries of the `exclude` array, so merge conflicts there are line-local. Delete an entry only when its file reads zero errors, and keep the array sorted as you found it.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; a function you write is an arrow.

### Done when

The plan's slice line is the specification: the 25 files typecheck with zero errors and leave the exclude array, and `pnpm build:board` builds the same bundles byte for byte (`minify: false`, baseline from the base commit). Lifted assertions, each with what a naive implementation would miss:

- **`pnpm typecheck` reports 0 errors**, and the exclude array holds none of the 25 paths (`git grep -nE 'build\.ts|corpus/(record-|jenkins-listing)|"\.\./scripts/|skills/plot/scripts/plot-' -- scripts/tsconfig.node-ts.json` returns only paths this slice does not own). Catches a file that is typed but still excluded, and one removed from the array that is still red.
- **`pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, `pnpm run typecheck` in the board and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` stay at 0.** The corpus recorders and the two build files are directly included by package configs as well as by the node-ts config, so typing them can turn a package typecheck red through a changed import.
- **Bundle comparison, 92 of 92.** Set `minify: false` in `packages/board/build.ts` and `packages/fleet/build.ts` as a local edit. On the base commit run `pnpm run build:board`, then `(cd skills/plot/scripts/board && shasum -a 256 *) > base.sha`. Type the build files, rebuild, write `after.sha`, then `cmp base.sha after.sha`. Restore both `minify` lines before you commit. Do not compare the minified build: it changes short names under unrelated edits (37 of 90 files). Catches a typing edit that changed what esbuild receives, which no typecheck sees.
- **The four shipped-script tests pass on Node 26:** `merger-token-check`, `review-writer`, `github-app-absent`, `host-commit-status` (all of the last, including the `/plot-commit-status\.mjs/` assertion at line 204 if the Convert slice left it). Run `plot-detached-run` and `plot-quiet-stretch` tests too. Catches a typing edit that changed a script's behaviour.
- **A script that a shell runs still runs.** For each of the nine, `node skills/plot/scripts/<name>.ts` with no arguments prints what it printed on the base commit, with an empty stderr and the same exit code. Catches a stripped-types failure the typechecker allows, such as a value import of a type.
- **The recorders still run.** Each `record-*.ts` reads host answers and writes corpus fixtures, so a run needs a host token. Do not run one. Instead read each diff for a changed runtime expression, and keep typing edits to annotations, `type` declarations and narrowing guards that preserve the old branch. If a guard changes which branch runs, say so in the PR body.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. The suites in the `CI suites` key run in the slice PR's CI, and a failure there comes back as a correction. **Do not run `test:e2e` locally,** and do not run `test/reconcile` in full. Run `scripts/check-shell-lines.sh pr`: this slice should touch no `.sh` file, so it should add no lines. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) that says the shipped scripts and build tools are typed.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. The PR targets `sprint/plot-runs-as-typescript`. In the PR body, state the base, the error count before and after for each group, the bundle comparison, and each declaration you wrote that is wider than the value it types, with the reason. Push the first real commit as soon as it exists, and merge `origin/sprint/plot-runs-as-typescript` before the PR opens and when it reports a conflict.

### Scope guard

This branch owns the 25 files above and their entries in the `exclude` array of `scripts/tsconfig.node-ts.json`, plus any ambient declaration or shared type helper the typing needs, plus the changeset.

It does not own:

- `infra/bundles-target-node-22`: the esbuild `target` (**78 `node20` sites in `packages/board/build.ts` and 1 in `packages/fleet/build.ts`, the same two files this slice types**), the launcher version check in `plot-dispatch.sh`, the Node 22.18 CI job, and the comment fixes. Its branch exists on origin at `cbf0bb493`. **Expect a conflict in both build files.** Merge the sprint branch often, and when `bundles-target-node-22` lands first, take its `target` lines whole and re-apply your type edits around them. Do not touch a `target` line.
- `infra/type-package-and-e2e-tests`: `packages/board/test`, `packages/fleet/test`, `packages/domain/test` and `test/e2e`, including `packages/board/test/vendored-helpers.test.ts`.
- `infra/type-contract-tests-a` to `-d`: every `test/reconcile` file, including `corpus-pin-shared-repo.test.ts`, `host-commit-status-corpus.test.ts` and `bitbucket-build-statuses.test.ts`, whose names say corpus or build and which are not corpus recorders.
- `infra/typed-js-closed`: the empty array, the docs and the `.mjs` half of every dual glob.
- Anything under `skills/plot/scripts/board/`, `packages/*/src` and the `.tsx` files.

Verified at dispatch on `origin/main` `feb7e03cc` and `origin/sprint/plot-runs-as-typescript` `d1127afe2`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
