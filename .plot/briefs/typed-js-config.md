## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Prepare)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/typed-js-config` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`; a person reads the gate and the codemod
- **Order:** this slice is first. Specifiers (`infra/ts-specifiers-direct`) waits on it, and Convert and everything after wait on Specifiers. Nothing waits on this slice except through that chain.

### What to build

Put the tooling for the whole conversion on `main` before any file moves: a gate that refuses new JavaScript, a strict tsconfig whose `exclude` array is the ratchet, and a codemod that renames, respells and auto-types. The conversion itself (317 renames) is the Convert slice, not this one. This slice renames none of the 317 files.

**The prepared commit is not in this clone.** The plan says commit `207ae724c` (rebased as `f0d8119c3` onto `origin/main` `c9ab31116`) exists as local branches `infra/typed-js-config` and `scratch/prep-rebase` on the plan author's machine, and nothing was pushed. At dispatch on 2026-12-12, `git cat-file -t` reports neither sha in this repository, `git for-each-ref` shows neither branch, and `origin` has no `infra/typed-js-config`. The plan records that its own panel saw the same absence. Do not wait for the commit. Rebuild the three files from the plan's description and its measurements below. If the author's clone is reachable (`git fetch <path> infra/typed-js-config`), use it as a starting point and still apply the "on top" list. Report which route you took in the PR body.

Files this slice delivers:

- `scripts/check-js-allowlist.sh` — compares against the merge base like `scripts/check-shell-lines.sh` and **stores no list**. It refuses a new tracked `.js`, `.mjs` or `.cjs`, except under `skills/plot/scripts/board/` (the 91 generated bundles) and `.changeset/changelog-functions.js`. It also refuses `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` and `as any` in converted files. A revert is exempt. Prepared version had 9 contract tests.
- `scripts/tsconfig.node-ts.json` — `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `NodeNext`, `ES2023`, `types: ["node"]`, `allowJs: false`, `noEmit`, plus the packages' three unused-code flags. It carries its own `exclude` array: the pending list. Root `pnpm typecheck` runs it, and `pnpm run typecheck:node-ts` runs it alone, with a CI step.
- `scripts/convert-js.ts` — rename (`git mv x.mjs x.ts`), respell relative specifiers (`'./helpers.mjs'` to `'./helpers.ts'`), then `inferFromUsage`. Idempotent. Prepared version had 8 contract tests. Default extension is `ts`.

On top of the prepared commit (it was built before the extension was chosen):

1. Name the slice's own files `.ts`, not `.mts`, and make `ts` the codemod's default.
2. Change the `.mts` globs in the tsconfig `include` and in the codemod's `infer()`. They see no `.ts` file until changed. **The codemod must read the same file list the gate checks.**
3. Add root `"type": "module"` to `package.json` and a `.changeset/package.json` holding `{"type":"commonjs"}`. Both are needed: without the first, Node prints `MODULE_TYPELESS_PACKAGE_JSON` on stderr for every `.ts` run and `tsc` reads the file as CommonJS (12,324 errors); without the second, `changelog-functions.js` stops loading by `require`. Verify `changeset status` still runs.
4. Collect `.test.ts` beside `.test.mjs` in `test/reconcile` through `package.json`, `ci.yml`, `scripts/contract-half.sh`, `local-checks.ts`, the `Local checks` and `CI suites` keys in `CLAUDE.md` (`ci.yml:98-101` reads them), `packages/board/package.json:50` and `packages/fleet/package.json:18`.
5. Add the suppression-comment grep and the revert exemption to the gate.
6. Commit the inventory's generator, or drop the inventory.
7. In the PR body, list the open plans that name a new `*.mjs` file at the time the PR opens. The owner of each decides: land before this PR, or be born `.ts`.
8. Drop `mods/plot-follow/bin/follow.mjs` from the codemod's `EXCLUDED` set and from the gate's exemptions. It converts too (`[question-mod]`, answered yes).
9. Regenerate `AGENTS.md` with `./scripts/check-agents-md.sh --write` after editing `CLAUDE.md`.

### Settled decisions — do not re-derive

- **Extension is `.ts`, not `.mts`.** Max answered "ext ts". The cost is the two package.json files in item 3, measured on Node 22.21.1, 24.20.0 and 26.13.0.
- **The ratchet is an `exclude` array in the tsconfig. There is no `scripts/ts-pending.txt`.** A tsconfig cannot read a text file, so that design could not run. Convert fills the array (about 250 entries), each typing slice deletes its own entries, Close requires it empty. This slice ships it empty or near-empty; the array never reaches `main` filled.
- **The gate stores no list.** It compares against the merge base like `check-shell-lines.sh`. An allowlist file is the wrong design; the inventory's description of one is wrong.
- **The gate that refuses a relative `.js` specifier in a `.ts` file (`scripts/check-ts-specifiers.sh`) belongs to Specifiers alone.** Do not add it here.
- **The 91 generated bundles stay `.mjs` (E1).** A PR may not carry them (`scripts/check-no-bundle-diff.sh`). `.changeset/changelog-functions.js` stays `.js` (E2); whether the changesets loader accepts `.cts` is unmeasured and a failure aborts the release. The 73 `.tsx` files stay (E3). Heredoc JavaScript in `.sh` files stays (E4); the gate cannot see it, and that is a rule, not a gate.
- **The codemod is a rename list plus respelling, nothing wider.** The sweep of strings that name a file (`build.ts:191`, `package.json` scripts, regexes with an escaped dot, `contract-halves.txt`, 119 files that name a shipped script) is the Convert slice. Do not start it here.
- **Do not rename the 317 files, push `scratch/prep-rebase`, or convert any existing file.** Prepare is tooling only.
- **Rules this repo keeps re-learning:** absent is not false (a missing reading never means "none"); branch on exit codes, not on whether stdout is empty; arrow functions in any new TypeScript you write; no unreviewed `as any`.

### Done when

The plan's slice line is the specification. Lifted assertions, each with what it catches:

- `tsc -p scripts/tsconfig.node-ts.json` reports 0 errors. Prepared version: 0 errors in 0.8 s on Node 26.13.0. Catches a tsconfig `include` that matches no file, which passes silently.
- `scripts/check-js-allowlist.sh` answers "No new JavaScript: clean" on this branch, and refuses a branch that adds a `.mjs` (test it with a throwaway file). Catches a gate that never fails.
- The gate refuses each of `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` and `as any` in a converted file, and passes a revert commit. One test per suppression comment.
- The contract tests of the gate and of the codemod run green (17 of 17 in the prepared version, before the `.ts` rename). The codemod test asserts idempotence: a second run changes nothing.
- Run the codemod over a scratch copy and confirm its file list equals the gate's. Catches the `.mts` glob mismatch above.
- `changeset status` runs, and `require('./.changeset/changelog-functions.js')` still returns the plugin. Catches a missing `.changeset/package.json`.
- A `.test.ts` placed in `test/reconcile` is collected by `pnpm run test:contracts`, by `contract-half.sh`, and by the suites selection that reads the `CI suites` key. Catches a glob that collects `.mjs` only.

Plus: a changeset for the new gate and the type setting (`'plot': patch`; description first, `bumps:` block last), `./scripts/check-agents-md.sh` clean after regeneration, and `scripts/check-shell-lines.sh pr` clean (the gate script is shell under `scripts/`, not `skills/`, so it should not count; confirm). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Merge `origin/main` before the PR opens: `main` takes about 130 commits a day and edits to `.mjs` files drift fast.

### Scope guard

This branch owns: `scripts/check-js-allowlist.sh`, `scripts/tsconfig.node-ts.json`, `scripts/convert-js.ts` and their tests, `package.json`, `.changeset/package.json`, the glob lines named in item 4, `CLAUDE.md`, the regenerated `AGENTS.md`, a changeset.

Not this branch: any of the 317 `.mjs` files, `scripts/check-ts-specifiers.sh` and `ts-strip-loader.mjs` (Specifiers), the exclude-array contents (Convert), the Node 22.18 job and `node22` build target (`infra/bundles-target-node-22`), and anything under `skills/plot/scripts/board/`.

Other slices of this plan wait on this one. No other plan holds a branch on these files that dispatch could verify at brief time; the open-plan list in item 7 is the check, done when the PR opens.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
