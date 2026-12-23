## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Specifiers)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/ts-specifiers-direct` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`; a person reads the codemod and the gate, and nobody reads 2,103 changed files line by line
- **Order:** Prepare (`infra/typed-js-config`, #4200) merged on 2026-12-12 and this slice is next. Convert (`infra/js-renamed-and-autotyped`) waits on this slice, so the typed files are born with `.ts` specifiers.

### What to build

Every relative `.js` specifier that names a `.ts` or `.tsx` file in the tracked TypeScript becomes the real file name. Measured on `f0d8119c3` on 2026-12-08: 6,459 specifiers in 2,103 of 2,502 tracked `.ts`/`.tsx` files. Node resolves only the real name, so `node packages/x/src/y.ts` fails on `from './decision.js'` for a file `decision.ts`. Today `packages/domain/test/fixtures/ts-strip-loader.mjs` papers over that: a resolver hook that falls back to the sibling `.ts` when a `.js` specifier does not resolve. After this slice no hook is needed, and deleting it is the proof.

The slice delivers five things:

1. **The rewrite.** A codemod, a regex over import positions: `from`, `import(`, bare `import`, `vi.mock`, `vi.importActual` and `require(`. It rewrites a specifier only where the target `.ts` or `.tsx` file exists and no real `.js` file does. The 2026-12-05 prototype was not kept, so write it again (about 40 lines). It need not ship: it is a one-off and the commit is the artefact. Commit the rewrite alone, so one sha names it.
2. **`allowImportingTsExtensions`** in `packages/domain`, `packages/board` and `packages/fleet` `tsconfig.json`. All three are already `noEmit`. `scripts/tsconfig.node-ts.json` already has it. esbuild, Vite and vitest resolve a `.ts` specifier as written.
3. **The loader is gone.** Delete `packages/domain/test/fixtures/ts-strip-loader.mjs`. Remove the reliance of its users and of the stand-in process on it: `bounded-run-group-stop.test.ts:21`, `bounded-run-late-signal.test.ts:21`, `plan-store-ref.test.ts:202` (passes `--import`), `packages/fleet/test/unit/registryd-stage-dirs.test.ts:12`, and any stand-in script those tests start. Run `git grep ts-strip-loader` until it finds only history. The loader is deleted here, so Convert never types it.
4. **`scripts/check-ts-specifiers.sh`**, a gate that refuses a relative `.js` specifier in a `.ts`/`.tsx` file. It reads the diff against the merge base the way `scripts/check-shell-lines.sh` and `scripts/check-js-allowlist.sh` do, and stores no list. Register it as Prepare registered its gate: the `Local checks` key in `CLAUDE.md`, `ci.yml`, and a row or entry wherever `check-js-allowlist.sh` is named (`git grep check-js-allowlist` lists the places). Regenerate `AGENTS.md` with `./scripts/check-agents-md.sh --write` after `CLAUDE.md` changes. Give the gate contract tests in `test/reconcile/` (a `.ts` test: Prepare made `.test.ts` collected): one that refuses a `.js` specifier for an existing `.ts` file, one that passes a `.js` specifier for a real `.js` file, and one that passes a clean tree.
5. **`.git-blame-ignore-revs`** at the repository root, listing the rewrite commit's full sha with a one-line comment. GitHub honours the file, so `blame` survives. The sha exists only after the commit exists and is rewritten by a squash merge, so see the settled decision below.

### Settled decisions — do not re-derive

- **In, and its own pull request.** Max chose to include the rewrite ("specifiers in", Q4) and a pull request of its own on `main` before the typed conversion (`[question-specifiers-pr]`, "ts spec own pr"). 2,103 files folded into the one conversion pull request would put about 2,400 files in a review already at 565.
- **The gate belongs to this slice alone.** Prepare deliberately did not add `check-ts-specifiers.sh`. Without it the fleet re-adds about the same number of specifiers as it writes imports.
- **Verification is two measurements, not the suites.** (1) `tsc --noEmit` in `packages/domain`, `packages/board` and `packages/fleet`: 0 errors after, measured 0, 0, 0 on 2026-12-08. (2) The 92 files of `skills/plot/scripts/board/` (91 bundles and the README), built with `minify: false` in both build files before and after on the same base commit, are byte-identical (`cmp` over `shasum -a 256` lines, 92 of 92). Do not compare the minified build: it differs under unrelated edits (37 of 90 files on 2026-12-05, the minifier choosing other short names). That comparison was not re-run and stays an observation. `minify: false` is a local edit for the comparison only: restore both build files before committing.
- **Six specifiers are skipped, by design.** Strings a test writes into a temp tree (`no-sync-spawn.test.ts` ×3, `ci-selection.test.ts` ×2), `stuck.test.ts:332`, and one type import in `registryd-wiring.test.ts` whose target file does not exist. Rewriting a string a test writes into a temp tree changes the test's fixture, not an import. Report any other skip rather than widening the regex.
- **It does not buy the removal of the bundles.** Adopters keep the bundles (npm dependencies) and the board keeps its Vite build. This slice lets `node packages/x/src/y.ts` run in a checkout and removes one hook. It changes no `.tsx`, Vite, vitest or bundler input.
- **12 board `TS1294` sites (`erasableSyntaxOnly`) stay,** unless a `node`-run test loads one of them after this slice. Run the four former loader users once with the loader gone; if one fails on `TS1294`, fix that site and name it in the PR body.
- **A generated bundle may not appear in the diff.** `scripts/check-no-bundle-diff.sh` refuses it, and `main` rebuilds the bundles after the merge. Rebuild only to compare, then restore the generated paths from the merge base.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; a function you write is an arrow; no `as any`.

**The blame-ignore sha.** The repository's merge method decides whether the commit sha survives. If the pull request is merged with a merge commit, the rewrite commit's sha is on `main`. If it is squash-merged, that sha vanishes and the entry names nothing. Check the repository's merge method before you rely on the entry: `gh api repos/plot-pm/plot --jq '{squash:.allow_squash_merge,merge:.allow_merge_commit,rebase:.allow_rebase_merge}'`. Report the answer in the PR body. If only squash is on, list the squash commit's sha in a follow-up commit to `main` after the merge, and say so in the PR body: this is unmeasured, so do not assert it holds.

### Done when

The plan's slice line is the specification: the 6,459 specifiers name the real file, `allowImportingTsExtensions` is on in the three `tsconfig`s, `ts-strip-loader.mjs` and every reliance on it are gone, the gate exists, and the rewrite commit is listed in `.git-blame-ignore-revs`. Lifted assertions, each with what a naive implementation would miss:

- `git grep -nE "from '\.\.?/[^']*\.js'"` over `*.ts`/`*.tsx` returns only the 6 skipped sites plus any specifier whose real file is a `.js`. Catches a regex that misses `import(`, `vi.mock`, `vi.importActual` or `require(` positions.
- `tsc --noEmit` reports 0 errors in all three packages. Catches `allowImportingTsExtensions` missing from one of them: tsc then reports TS5097 on every rewritten import in that package.
- The `minify: false` byte comparison, 92 of 92. Catches a rewrite that changed a string that is not an import, such as a message or a fixture path that reaches a bundle.
- `node packages/domain/src/<any small module>.ts`-style direct run works with no `--import`. Run it for the four former loader users' tests: `node --test` or `vitest` as each uses today. Catches a deleted loader that something still registers.
- The gate refuses a throwaway `.ts` file that imports `'./x.js'` where `x.ts` exists, exits non-zero, and names the file and line. Catches a gate that never fails.
- The codemod is idempotent: a second run changes nothing.
- A `vi.mock('./x.js')` rewritten to `'./x.ts'` still mocks the module `import ... from './x.ts'` loads. Run one such test. Catches a half-rewrite: the mock and the import must name the same specifier, or the mock silently stops applying.

Plus: a changeset for the new gate (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean). Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit, before each push, and run what it prints; a 2,100-file change selects about every suite, so the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh pr` counts shell under `skills/` only; the new gate is under `scripts/`, so it should not count: run the check and read the answer.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. In the PR body, state the two measurements with the commands that produced them, the six skipped specifiers, and the merge-method answer. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the rewritten specifiers in tracked `.ts`/`.tsx` files, the three package `tsconfig.json` files, the loader and its four users, `scripts/check-ts-specifiers.sh` and its test, the registration of that gate (`CLAUDE.md`, `AGENTS.md`, `ci.yml`), `.git-blame-ignore-revs` and the changeset.

It does not own: renames of `.mjs` files (Convert), types or `exclude` entries in `scripts/tsconfig.node-ts.json` (Convert and the typing slices), the node22 build target and launcher checks (`infra/bundles-target-node-22`), and any `.sh` under `skills/`. Verified at dispatch on `origin/main` `969bb4df5`: no `infra/*` branch exists on origin and no open pull request changes more than 150 files, so no collision is known. The rewrite touches 2,103 files, so any open branch that edits a TypeScript import line will conflict on rebase; take the rebase as the cost and re-run the codemod on the merged tree instead of resolving imports by hand (it is idempotent). Merge `origin/main` into the branch daily and re-run it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
