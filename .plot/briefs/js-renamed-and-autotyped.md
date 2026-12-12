## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Convert)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/js-renamed-and-autotyped` (base: the integration base `sprint/plot-runs-as-typescript` — see *Base* below)
- **Ends as:** one PR into the integration base, opened with `plot-open-pr.sh`; the one PR into `main` opens only at Close
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`; a person reads the codemod run, the sweep and the three typed helpers. Nobody reads 565 renamed files line by line.
- **Order:** Prepare (`infra/typed-js-config`, #4200) and Specifiers (`infra/ts-specifiers-direct`, #4207) are merged on `main`, so this slice is next. Runtime (`infra/bundles-target-node-22`), the five typing slices and Close wait on this slice.

### Base — read this before you cut anything

The plan names the integration base `sprint/plot-runs-as-typescript` (`[question-shape]`, "ts base sprint"), because `ci.yml` runs pull-request CI only into `main` and `sprint/**`. Verified at dispatch on `origin/main` `eb43a7572`: **`git ls-remote --heads origin 'sprint/*'` lists no such branch**, and the plan file lives on `main` only. A slice's base is derived from where the plan file lives (`rules/slice-base.ts`), so the tooling reads this slice's base as `main`. The plan says nothing here has run a base for a plan that `main` holds.

So: do not open a pull request into `main`. That would break "one PR" and merge 565 files with an untyped tail. If `origin/sprint/plot-runs-as-typescript` exists when you start, cut the branch from it and target it. If it does not, **stop and report** that the base is missing. Creating the base is a person's decision, not part of this slice. This is the plan's own open mechanism, not a defect to work around.

### What to build

Convert 317 hand-written JavaScript files to `.ts` and make `pnpm typecheck` stay green while about 250 of them are still red. Today `main` has 326 tracked `.js`/`.mjs`/`.cjs` files outside the bundle directory, against the plan's 319 hand-written on 2026-12-08, because `main` kept moving. Do not trust either number. Run `node scripts/convert-js.ts --list` at the start and again after each merge of `origin/main`. It prints the files the tsconfig `include` matches, and `scripts/check-js-allowlist.sh` reads the same list.

The slice is three layers, so a reviewer can read each:

1. **The rename commit.** `node scripts/convert-js.ts --ext ts --no-infer` renames each convertible file with `git mv` and respells the relative specifiers that name a renamed file. Measured on 2026-12-08: 317 renames, 360 respelled specifiers, 245 existing `.ts` files whose imports named a renamed helper, 565 files touched. Add **every reference in the sweep** to this commit (below). The mod helper `mods/plot-follow/bin/follow.mjs` converts too (`[question-mod]`, "ts mod yes"), including the spawn line `node ${plugin.root}/bin/follow.mjs`. Only `.changeset/changelog-functions.js` stays JavaScript (E2), and the codemod's `EXCLUDED` set already holds only it.
2. **The auto-fix commit.** `inferFromUsage` over the renamed files, by the same script without `--no-infer`. Measured: 9,522 → 4,259 errors, 308 files edited, +2,883 / −2,844 lines, 22.5 s. A script reproduces it, so a reviewer samples it.
3. **The pending list.** `scripts/tsconfig.node-ts.json`'s `exclude` array names every file still red (about 250). It is the ratchet, and each typing slice deletes its own entries. Add the array in this slice, then type only the three helpers below.

**Type three helpers, and only those, in this slice.** `ci.yml` typechecks `packages/domain` and `packages/board` on every pull request, and an excluded file's importers still pull it in. Measured on the converted tree: domain 200 errors and board 220 before excludes. After excluding the directly included files, three helpers that already-typed tests import stay red: `test/reconcile/own-process.ts` (16 errors), `rm-tree.ts` (11; the board and fleet copies) and `packages/fleet/test/census/sandbox.ts` (1). About 28 errors in all. Type them. Put every other still-red converted file in the exclude array of the tsconfig that reads it. A corpus recorder or `build.ts` that a package `include` names directly (`packages/domain/corpus/*`, `jenkins-listing.ts`, `packages/board/build.ts`, `vendored-helpers.ts`) goes in that package's own `exclude`.

### Settled decisions — do not re-derive

- **Root `"type": "module"` and `.changeset/package.json` `{"type":"commonjs"}`.** Prepare may have added them: read `package.json` first and add only what is missing. Without the root `type`, a `.ts` file reads as CommonJS and the count is 12,324 instead of 9,522, and Node prints `MODULE_TYPELESS_PACKAGE_JSON` on stderr for every run, which breaks any test that spawns a script and expects empty stderr.
- **`.ts`, not `.mts`.** Max chose "ext ts". Every file is `.ts`.
- **The sweep is wider than imports.** The codemod respells specifiers and nothing else. A bare `sed` over the nine shipped-script names fixed the paths and missed one regex, so do not shortcut it. Each of these needs its own edit:
  - `package.json` scripts `node build.mjs` in `packages/board` and `packages/fleet`, and `packages/board/package.json:50` and `packages/fleet/package.json:18` (`node --test … test/*.test.mjs`).
  - `packages/board/build.ts:191`: `readFileSync(path.join(here, 'build.mjs'))` fails `ENOENT` after the rename.
  - `packages/board/tsconfig.json` `include: [..., "build.mjs"]`.
  - **119 tracked files outside the bundles name one of the nine shipped scripts** with an `.mjs` suffix (10 under `packages/*/src`, 17 test files, the rest docs and gates). Include **regexes with an escaped dot**: `host-commit-status.test.ts:204` asserts `/plot-commit-status\.mjs/` and is the one failure left after a path fix. Grep for `\.mjs` with the backslash too.
  - `scripts/contract-halves.txt` holds 106 `test/reconcile/*.mjs` paths. A rename that misses it moves those files to the checksum split **with no error**. `scripts/contract-half.sh:32` and `ci.yml:1218` read it.
  - `packages/domain/test/local-checks.test.ts`, `ci-selection.test.ts` and `refs-git-local-checks.test.ts` name `.test.mjs`.
  - The `Local checks` and `CI suites` keys in `CLAUDE.md` (`test/reconcile/*.test.mjs`, `*gate*.test.mjs`), which `ci.yml:98-101` reads. Run `./scripts/check-agents-md.sh --write` after you change `CLAUDE.md`.
  - `ci.yml`, `release.yml`, `scripts/owned-run.sh`, the `check-*.sh` gates, `state-inventory.json`, docs, and about 25 heredoc and `node -e` sites in 12 `.sh` files that import a renamed file by name. The heredoc JavaScript itself stays (E4); only a reference to a renamed file changes.
  - The shipped scripts' shell callers: `plot-host.sh` (about lines 4227 and 5718-5720), `plot-push-main.sh` (118-131), `plot-quiet-stretch.sh` (175). Line numbers drift: grep for the names.
- **The nine shipped scripts rename in place (shape A).** `plot-detached-run`, `plot-quiet-stretch`, `plot-github-app`, `plot-commit-status`, `plot-bitbucket-commit-status`, `plot-merger-token`, `plot-push-lock`, `plot-push-writer-app` and `plot-review-writer`. They have no npm dependency, and Node 22.18.0 ran 46 of 47 of their converted tests, as Node 26.13.0 did. Building them from TypeScript into generated `.mjs` (shape B) was dropped when the adopter floor became 22.18.
- **A bundle is never converted and never committed.** The 91 `.mjs` under `skills/plot/scripts/board/` are esbuild output (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR, and `main` rebuilds them after the merge.
- **The 73 `.tsx` files and `packages/*/src` stay as they are** (E3, and *Not done*). No `target`/`lib` bump, no change to `node-pin.ts`, `worker-start.ts` or `plot-fleetctl.sh` (`[question-adopter-node-pin]`).
- **Adding types to an existing `function` is passing through, so it stays a declaration.** A function whose body you rewrite becomes an arrow. No gate enforces this outside `packages/domain/src/`.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `check-js-allowlist.sh` refuses them with a grep. A `{}` or `unknown` annotation that only silences an error passes the grep and not review: do not write one.
- **Do not add a wildcard `declare module '*.mjs'`.** It types every import `any` and makes the green count meaningless. Only 5 `TS2307` errors appeared; give each an ambient declaration of its own.
- **Run the codemod after every merge of `origin/main`.** Measured over 7 days to 2026-12-05, `main` touched 41 of the 315 convertible files, and Prepare's gate now births new files as `.ts`. A file `main` edited after the rename merges cleanly through rename detection but arrives untyped. Merge `origin/main` at least daily and before the PR opens, run `node scripts/convert-js.ts` (idempotent, lists what it converted), then read the typecheck.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; a function you write is an arrow.

### Done when

The plan's slice line is the specification: green `pnpm typecheck` and green domain, board and fleet package typechecks, `pnpm build:board` byte-identical when built with `minify: false` against a baseline from the base commit, and a named sample of renamed tests run. Lifted assertions, each with what a naive implementation would miss:

- **`pnpm typecheck` and `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, the board's `pnpm run typecheck` and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` all report 0 errors.** Catches an exclude list that clears the config's own errors and leaves a package's `include` red through a transitive import.
- **Bundle comparison, 92 of 92.** Set `minify: false` in `packages/board/build.ts` and `packages/fleet/build.ts` as a local edit. Build on the base commit, then `(cd skills/plot/scripts/board && shasum -a 256 *) > base.sha`. Rename, rebuild, write `after.sha`, then `cmp base.sha after.sha`. Restore both build files before you commit, and restore the generated bundle paths from the merge base. Do not compare the minified build: it changes short names under unrelated edits (37 of 90 files). The comparison catches the `build.ts:191` self-read and the `package.json` `node build.mjs` scripts: both fail loudly after a rename that missed them.
- **A named sample runs on Node 26:** `scan-index`, `unattended`, and the four shipped-script tests (`merger-token-check`, `review-writer`, `github-app-absent`, `host-commit-status`). All of `host-commit-status` passes, including line 204's regex. Catches the sweep miss above.
- **`git grep -nE '\.mjs' -- ':!skills/plot/scripts/board/'`**: read every hit. Each is a bundle name, a history note, E4 or a deliberate string. Name the survivors in the PR body. Catches a reference the sweep missed that no typecheck sees.
- **`scripts/contract-halves.txt` names only files that exist.** `git ls-files` over its lines returns every path. Catches the silent move to the checksum split.
- **`node scripts/convert-js.ts` run a second time changes nothing.** Catches a non-idempotent respell.
- **`mods/plot-follow/bin/follow.ts` exists, the mod's spawn line names it, and `node mods/plot-follow/bin/follow.ts --help`-style direct run starts** (read what the mod calls it with). Catches a rename that leaves the spawn on the dead name.
- **`scripts/check-js-allowlist.sh` answers clean on the merge base**, and the exclude array holds no path that no longer exists.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. Over 236 renamed tests it selects about the whole contract suite, so the suites in the `CI suites` key run in the slice pull request's CI and a failure there comes back as a correction. List no full suite in the PR. **Do not run `test:e2e` locally,** and do not run `test/reconcile` in full. Run `scripts/check-shell-lines.sh pr`: it refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits `.sh` references (renames inside existing lines), so it should add no lines. If a `.sh` file grows, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, so joining statements with `;` or `&&` or folding `fi` or `done` is no payment, and it stores no number and grants no exemption. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) naming the shipped scripts' rename.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves) only after the base question above is settled. It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. In the PR body, state the base and the commands that produced the counts (317 renamed, 360 respelled, errors before and after `inferFromUsage`, the exclude array's length), the bundle comparison, the surviving `.mjs` references and the three typed helpers. Push the first real commit as soon as it exists, and merge `origin/main` daily.

### Scope guard

This branch owns: the rename and respell of the hand-written JavaScript, the sweep above, the auto-fix, the exclude arrays in `scripts/tsconfig.node-ts.json` and the three packages' tsconfigs, the types of `own-process.ts`, the two `rm-tree.ts` copies and `sandbox.ts`, the root and `.changeset` `package.json` `type` fields if Prepare left them, and the changeset.

It does not own: types for any other red file (the five typing slices own those), the `node22` build target, the launcher version check and the Node 22.18 job (`infra/bundles-target-node-22`), the closing edits to the docs and the empty exclude array (`infra/typed-js-closed`), any specifier rewrite (Specifiers merged), and anything under `skills/plot/scripts/board/`.

Verified at dispatch on `origin/main` `eb43a7572`: no `infra/js-*` or `sprint/*` branch exists on origin. This slice edits the `Local checks` and `CI suites` keys in `CLAUDE.md`, `ci.yml` and about 565 other files, so any open branch that edits one of the 317 files rebases onto a `.ts` file, and git follows the rename. Take that as the cost. Dispatch of other branches pauses for the merge window, which is a person's control and not yours.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
