## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Type: contract tests c)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/type-contract-tests-c` (base: the integration base `sprint/plot-runs-as-typescript`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`, opened with `plot-open-pr.sh`. Never a PR into `main`: the one PR into `main` opens only at Close.
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`. The plan intends a person to read the declarations of each typing slice before it merges into the base, because a `{}` or `unknown` annotation passes the gate and only review catches it.
- **Order:** Prepare (#4200), Specifiers (#4207) and Convert (#4215) are merged. This slice runs in parallel with `infra/bundles-target-node-22`, `infra/type-tools-corpus-and-shipped-scripts`, `infra/type-package-and-e2e-tests` and `infra/type-contract-tests-a`, `-b` and `-d`. `infra/typed-js-closed` waits on all of them.

### Base

`origin/sprint/plot-runs-as-typescript` exists, so cut the branch from it and target it. If a dispatch reads the base as `main`, stop and report: the plan's own open mechanism is that a slice's base derives from where the plan file lives, and a plan that `main` holds reads as a `main` base.

### What to build

Remove the 47 files below from the `exclude` array of `scripts/tsconfig.node-ts.json` by making them typecheck with zero errors under `strict`. The plan says each of the four contract-test slices takes "its list", cut when the slice is cut. This is the cut, measured on 2026-12-13 on the sprint tip (code identical at `037bd0337` and `09e25488b`, which differ only in brief files): take the 187 `test/reconcile` entries out of the array, run `tsc -p` over the rest, and count errors per file. **2,908 errors in 186 files; one entry, `app-key-path.test.ts`, reads 0 and belongs to `-b`, which deletes its entry.** The plan's 2,749 was measured on 2026-12-08 and has drifted, so re-measure at the start.

**How the four lists were cut, so `-a`, `-b` and `-d` and this slice never overlap.** Sort the 187 `test/reconcile` entries of the array by error count descending, then by path ascending. Walk that order and give each file to the list with the fewest errors so far, ties to the earlier letter (`a`, `b`, `c`, `d`). Result: **727 errors in each list**, with 46 files in `a`, 46 in `b`, 47 in `c` and 48 in `d`. `host.test` (325) and `scan.test` (251) are the two largest files and sit in other lists; this slice holds `fleetctl.test` (172) as its largest. The plan's remark that `scan.test` is the sole member of one list does not hold under this cut: 251 errors is not a quarter of 2,908. If you re-measure and a count differs by a few, keep the list below: it is the ownership, and the counts are only the guide. Do not move a file between lists.

**Your list (error count in brackets, measured):**

- `test/reconcile/approve-entry.test.ts` (14)
- `test/reconcile/approve-sandbox.ts` (10)
- `test/reconcile/approve-takes-effect.test.ts` (3)
- `test/reconcile/automation-spectrum.test.ts` (7)
- `test/reconcile/bash32-gate.test.ts` (2)
- `test/reconcile/bitbucket-cut-merged-list.test.ts` (6)
- `test/reconcile/brief-name-gate.test.ts` (25)
- `test/reconcile/capabilities.test.ts` (20)
- `test/reconcile/charter-reaches-launch.test.ts` (6)
- `test/reconcile/ci-tiers.test.ts` (33)
- `test/reconcile/corpus-pin-shared-repo.test.ts` (15)
- `test/reconcile/count-fleet-turns.test.ts` (32)
- `test/reconcile/declaration-hop.test.ts` (1)
- `test/reconcile/deferred-keeps-branch.test.ts` (2)
- `test/reconcile/deliver-commit-slices.test.ts` (3)
- `test/reconcile/deliver-two-format-scan.test.ts` (9)
- `test/reconcile/design-restart.test.ts` (14)
- `test/reconcile/dispatch.test.ts` (84)
- `test/reconcile/dispatchwaits.test.ts` (55)
- `test/reconcile/fleetclaimable.test.ts` (7)
- `test/reconcile/fleetctl.test.ts` (172)
- `test/reconcile/fleetdelivered.test.ts` (23)
- `test/reconcile/free-window.test.ts` (1)
- `test/reconcile/gates-launcher.test.ts` (3)
- `test/reconcile/github-app-absent.test.ts` (2)
- `test/reconcile/install-hooks.test.ts` (55)
- `test/reconcile/launcher-bundles-gate.test.ts` (1)
- `test/reconcile/moved-worker-pid.test.ts` (3)
- `test/reconcile/openpr.test.ts` (12)
- `test/reconcile/pid-reuse.test.ts` (19)
- `test/reconcile/plan-routes-gate.test.ts` (1)
- `test/reconcile/prose-says-slice-gate.test.ts` (2)
- `test/reconcile/reap-log.test.ts` (10)
- `test/reconcile/release-validate-relay.test.ts` (4)
- `test/reconcile/replay-phase-gate.test.ts` (5)
- `test/reconcile/scan-review-bypass.test.ts` (8)
- `test/reconcile/scan-unread-waits.test.ts` (9)
- `test/reconcile/second-slice.test.ts` (3)
- `test/reconcile/section-20-reads-section-3-evidence.test.ts` (1)
- `test/reconcile/shell-lines.test.ts` (6)
- `test/reconcile/spawn-contract-gate.test.ts` (2)
- `test/reconcile/state-branch-read.test.ts` (4)
- `test/reconcile/step-bounds-gate.test.ts` (14)
- `test/reconcile/unattended.test.ts` (2)
- `test/reconcile/worker-start.test.ts` (5)
- `test/reconcile/workeridle.test.ts` (1)
- `test/reconcile/workerstate.test.ts` (11)

`test/reconcile/own-process.ts` and the other helpers (`leftover-booking.ts`, `registry-watcher.ts`, `rest-pulls-shim.ts`, the `fixtures/` directory) are not in the array: Convert typed them. `approve-sandbox.ts` (10) is in the array and in this list, and other lists' tests import it, so type it first and merge often: a typing change to it must not narrow a parameter another list's tests call. Keep its exported signatures as wide as its callers need.

Three files outside `test/reconcile` also show errors when the array is cut open (`scripts/count-fleet-turns.ts` 53, `skills/plot/scripts/plot-github-app.ts` 8, `scripts/count-master-diagnosis.ts` 1). They belong to `infra/type-tools-corpus-and-shipped-scripts`, and they appear only because a test here imports them. `count-fleet-turns.test.ts` and `github-app-absent.test.ts` are yours and read those modules: where a type error arrives through an import, wait for or merge that slice rather than editing its file.

Error families to expect, from the plan's recipes: annotate a `let x = null` declaration and guard at use for `TS18046`; mark trailing parameters optional where the body already checks them for `TS2554`; give a string-indexed object a `Record<string, T>` type for `TS7053`; one shared `errorMessage(e: unknown)` helper for a `catch (e)`, not inline casts. Look for an existing helper in `test/reconcile/` before you write a second one, and put a helper that two lists need into a file of its own so the lists do not collide in one file.

### Settled decisions — do not re-derive

- **`.ts`, not `.mts`, and relative imports name the `.ts` file.** Max chose "ext ts" and "specifiers in". `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier in a `.ts` file.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `scripts/check-js-allowlist.sh` refuses them by grep in every file the tsconfig includes. The count is zero, not a ratchet. A `{}` or `unknown` annotation that only silences an error passes the grep, so do not write one: type the value the test actually builds.
- **Do not add a wildcard `declare module '*.mjs'`.** It types every import `any` and makes the green count meaningless. A `TS2307` for an untyped bundle gets an ambient declaration of its own.
- **A typing commit changes no behaviour.** Add annotations, `type` declarations and narrowing guards that keep the old branch. If a guard changes which branch a test runs, or a test asserted something only because a type was loose, say so in the PR body.
- **Adding types to an existing `function` declaration is passing through: it stays a declaration.** A function whose body you rewrite becomes an arrow, including a new test helper. No gate enforces this outside `packages/domain/src/`, so a reviewer applies the unit-is-the-function test.
- **The bundles under `skills/plot/scripts/board/` are generated and never committed** (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR and `main` rebuilds them after the merge.
- **The ratchet is one shared file.** Each typing slice edits only its own entries of the `exclude` array, so merge conflicts there are line-local. Delete an entry only when its file reads zero errors, and keep the array sorted as you found it.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; a function you write is an arrow.

### Done when

The plan's slice line is the specification: the files named above typecheck with zero errors, leave the exclude array, and **the tests of those files pass**. Lifted assertions, each with what a naive implementation would miss:

- **`pnpm typecheck` reports 0 errors**, and the exclude array holds none of the 47 paths (`git grep -nF -f <(printf '%s\n' <your 47 basenames>) -- scripts/tsconfig.node-ts.json` returns nothing). Catches a file that is typed but still excluded, and one removed from the array that is still red.
- **The package typechecks stay at 0:** `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, `pnpm run typecheck` in the board and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .`. Catches a changed shared helper that turned a package red.
- **Run each of your 47 test files, one at a time, on Node 26:** `node --test test/reconcile/<file>.test.ts`. Run them in groups of two or three at the most, never `test/reconcile` in full and never a loop that starts them all: the plan's own cost note is the 53-process load measured on 2026-08-31. Compare the pass count with the base commit's count for the same file, taken before your first edit, and record both in the PR body. Catches a typing edit that changed what a test runs or asserts, which no typecheck sees. A file that fails on the base commit fails the same way after; say so rather than fixing it here.
- **No test asserts its own file name or path.** Convert already fixed the 25 files that inspect `process.argv[1]` or a path in a message, and the escaped-dot regular expression in `host-commit-status.test.ts` is another list's. If one of yours still names a `.mjs` file that no longer exists, fix the name and say so.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. Its output will name nearly the whole contract suite for a change of this size: **do not run that suite locally**. It runs in the slice PR's CI, and a failure there comes back as a correction. **Do not run `test:e2e` locally.** Run `scripts/check-shell-lines.sh pr`: this slice touches no `.sh` file, so it adds no lines. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) that says the contract tests are typed.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. The PR targets `sprint/plot-runs-as-typescript`. In the PR body, state the base, the error count before and after (per file for the five largest), the pass counts of your test files before and after, and each declaration you wrote that is wider than the value it types, with the reason. Push the first real commit as soon as it exists, and merge `origin/sprint/plot-runs-as-typescript` before the PR opens and whenever it reports a conflict: three other typing slices edit the same array.

### Scope guard

This branch owns the 47 files above and their entries in the `exclude` array of `scripts/tsconfig.node-ts.json`, plus the changeset, plus a shared helper file for `test/reconcile` if two of your files need one.

It does not own:

- `infra/type-contract-tests-a`, `-b`, `-d`: every other `test/reconcile` entry in the array (140 files, including `host.test`, `scan.test`, `workerloop.test` and `host-commit-status.test`). A file of theirs that your test imports is read, not edited.
- `infra/type-tools-corpus-and-shipped-scripts`: `scripts/`, `packages/domain/corpus`, the two build files, `vendored-helpers.ts` and the nine shipped scripts.
- `infra/type-package-and-e2e-tests`: `packages/board/test`, `packages/fleet/test`, `packages/domain/test` and `test/e2e`.
- `infra/bundles-target-node-22`: the esbuild `target`, the launcher version check, the Node 22.18 CI job and the comment fixes.
- `infra/typed-js-closed`: the empty array, the docs and the `.mjs` half of every dual glob.
- Anything under `skills/plot/scripts/board/`, `packages/*/src` and the `.tsx` files.

Verified at dispatch on `origin/main` `370f57d23` and `origin/sprint/plot-runs-as-typescript` `09e25488b`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
