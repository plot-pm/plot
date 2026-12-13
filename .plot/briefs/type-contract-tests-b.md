## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Type: contract tests, list b)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/type-contract-tests-b` (base: the integration base `sprint/plot-runs-as-typescript`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`, opened with `plot-open-pr.sh`. Never a PR into `main`: the one PR into `main` opens only at Close.
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`. A person reads the declarations of each typing slice before it merges into the base, because a `{}` or `unknown` annotation passes the gate and only review catches it.
- **Order:** Prepare (#4200), Specifiers (#4207) and Convert (#4215) are merged. This slice runs in parallel with `infra/bundles-target-node-22`, `infra/type-tools-corpus-and-shipped-scripts`, `infra/type-package-and-e2e-tests` and `infra/type-contract-tests-a`, `-c`, `-d`. `infra/typed-js-closed` waits on all of them.

### Base

`origin/sprint/plot-runs-as-typescript` exists (tip `d1127afe2`, the merge of #4215). Cut the branch from it and target it. If a dispatch reads the base as `main`, stop and report: the plan's own open mechanism is that a slice's base derives from where the plan file lives.

### What to build

Remove 47 files of `test/reconcile` from the `exclude` array of `scripts/tsconfig.node-ts.json` by making them typecheck with zero errors under `strict`. The plan says "its list" and names none, so this brief cuts it. Measured on `d1127afe2` on 2026-12-13: take every `../test/reconcile/` entry out of the array (186 of 187 read errors; `app-key-path.test.ts` reads 0), run `tsc -p` over the rest, count errors per file: **2,908 errors in 186 files.** The plan's 2,749 was measured on 2026-12-08.

**The partition rule, so the four briefs agree:** sort the 186 files by error count descending and by name for ties; give each file in turn to the list with the fewest errors so far, the lowest letter first on a tie. Result: `a` 727 errors in 45 files, **`b` 727 in 46**, `c` 727 in 47, `d` 727 in 48. This differs from the plan's sentence that `scan.test` is the sole member of one list: it holds 251 of 727 errors here and shares list `b` with 45 smaller files, because a list of one file would carry 251 against a mean of 727. `app-key-path.test.ts` (0 errors) also belongs to list `b`: delete its entry.

**List b (error count in brackets, measured on `d1127afe2`):**

- `adoption-guide.test.ts` (10)
- `approve-in-session-same-branch.test.ts` (3)
- `artifact.test.ts` (7)
- `boardctl.test.ts` (11)
- `bundle-commit-gate.test.ts` (7)
- `card-presentation-gate.test.ts` (1)
- `ci-selection-jobs.test.ts` (39)
- `conflicts.test.ts` (1)
- `context.test.ts` (3)
- `contract-half.test.ts` (8)
- `decision-count.test.ts` (54)
- `deliver-tells-the-tracker.test.ts` (12)
- `fleetbatch.test.ts` (1)
- `fleetreadref.test.ts` (3)
- `fleetsubject.test.ts` (24)
- `fleetunapproved.test.ts` (2)
- `host-commit-status-corpus.test.ts` (10)
- `host-pr-comment.test.ts` (21)
- `host-pr-review.test.ts` (16)
- `impl-status-index.test.ts` (17)
- `installed-plugin-docs.test.ts` (1)
- `main-checkout-writers.test.ts` (4)
- `mergequeue.test.ts` (8)
- `migrate.test.ts` (3)
- `own-process.test.ts` (1)
- `parser.test.ts` (19)
- `plan-hints.test.ts` (2)
- `reap-agent-liveness.test.ts` (6)
- `reap-failed-readings.test.ts` (5)
- `reap-manifest.test.ts` (7)
- `reap-npm-layout.test.ts` (1)
- `record-in-planning-clone.test.ts` (15)
- `record-pr.test.ts` (2)
- `release-claim-only.test.ts` (5)
- `scan-temp-counts.test.ts` (4)
- `scan-unread-branch-items.test.ts` (14)
- `scan-unread-headings.test.ts` (3)
- `scan.test.ts` (251)
- `session-id.test.ts` (10)
- `slice-names-its-agent.test.ts` (13)
- `sprintcandidates.test.ts` (31)
- `sprintrelease.test.ts` (61)
- `state-declaration-gate.test.ts` (2)
- `temp-paths-gate.test.ts` (1)
- `verify-pinned-run.test.ts` (3)
- `waitforwork.test.ts` (5)

Error families differ by file, so re-measure at the start with the command above and work the largest files first (`scan.test` 251, `sprintrelease.test` 61, `decision-count.test` 54, `ci-selection-jobs.test` 39). The plan's recipes apply: annotate a `let x = null` declaration and guard at use for `TS18046`; mark trailing parameters optional where the body already checks them for `TS2554`; give a string-indexed object a `Record<string, T>` type for `TS7053`; one shared `errorMessage(e: unknown)` helper for a `catch (e)`, not inline casts. A helper that several lists share (for example a `test/reconcile/helpers.ts` or `sandbox`) belongs to the slice that types it first; if you need a type from one that another list owns, import it and do not edit it, and report the dependency.

### Settled decisions — do not re-derive

- **`.ts`, not `.mts`, and relative imports name the `.ts` file.** Max chose "ext ts" and "specifiers in". `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier in a `.ts` file.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `scripts/check-js-allowlist.sh` refuses them by grep in every file the tsconfig includes. The count is zero, not a ratchet. A `{}` or `unknown` annotation that only silences an error passes the grep, so do not write one.
- **Do not add a wildcard `declare module '*.mjs'`.** It types every import `any` and makes the green count meaningless. A `TS2307` for an untyped bundle gets an ambient declaration of its own.
- **A typing commit changes no behaviour and weakens no assertion.** Read a test before you annotate it. Do not delete an assertion, loosen a regular expression or skip a test to clear an error.
- **Adding types to an existing `function` declaration is passing through: it stays a declaration.** A function whose body you rewrite becomes an arrow.
- **The bundles under `skills/plot/scripts/board/` are generated and never committed** (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR. Run `pnpm build:board` only to test; restore the generated paths before you push.
- **The ratchet is one shared file.** Each typing slice edits only its own entries of the `exclude` array, so conflicts there are line-local. Delete an entry only when its file reads zero errors, and keep the array sorted as you found it.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty.

### Done when

The plan's slice line is the specification: the files of list b typecheck with zero errors and leave the exclude array, and the tests of those files pass. Lifted assertions:

- **`pnpm run typecheck:node-ts` reports 0 errors** and the exclude array holds none of the 47 list-b paths (`git grep -n 'test/reconcile' -- scripts/tsconfig.node-ts.json` returns only files of lists a, c and d). Catches a file that is typed but still excluded, and one removed from the array that is still red.
- **`pnpm run typecheck` stays at 0** in the root, domain, board and fleet configs. A helper typed for a test can turn a package typecheck red through a changed import.
- **Each list-b test passes on Node 26 as it passed on the base commit:** run `node --test test/reconcile/<name>.test.ts` for the 47 files, a few at a time, never the whole directory in one run and never `test:e2e` (CI runs both). A test that failed on the base commit for a reason unrelated to typing (the plan found one: a regular expression asserting `plot-commit-status\.mjs`) is reported in the PR body and not fixed here unless it sits in list b. Catches a typing edit that changed what a test asserts.
- **No assertion count drops.** For each file, the number of test cases (`node --test` reporter's `tests` total) equals the base commit's. Catches a deleted or merged test.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. It selects about the whole contract suite for this change; run the typecheck lines and the gate scripts, run the contract tests of your own 47 files, and leave the rest to the slice PR's CI. Run `scripts/check-shell-lines.sh pr`: this slice touches no `.sh` file. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) that says the contract tests of list b are typed.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. The PR targets `sprint/plot-runs-as-typescript`. In the PR body, state the base, the error count before and after, the test-case count per file against the base, and each declaration you wrote that is wider than the value it types, with the reason. Push the first real commit as soon as it exists, and merge `origin/sprint/plot-runs-as-typescript` before the PR opens and whenever it reports a conflict.

### Scope guard

This branch owns the 47 files above and their entries in the `exclude` array of `scripts/tsconfig.node-ts.json`, plus an ambient declaration or shared type helper the typing needs, plus the changeset.

It does not own:

- `infra/type-contract-tests-a`, `-c` and `-d`: every other `test/reconcile` file in the exclude array, partitioned by the rule above. Do not edit their files; on a dependency, import and report.
- `infra/type-tools-corpus-and-shipped-scripts`: `scripts/`, the corpus recorders, the build tools and the nine shipped scripts. `host-commit-status-corpus.test.ts` is a test and stays in list b.
- `infra/bundles-target-node-22`: the esbuild `target`, the launcher version check, the Node 22.18 CI job.
- `infra/type-package-and-e2e-tests`: `packages/*/test` and `test/e2e`.
- `infra/typed-js-closed`: the empty array, the docs and the `.mjs` half of every dual glob.
- Anything under `skills/plot/scripts/board/`, `packages/*/src` and the `.tsx` files.

Verified at dispatch on `origin/main` `c506cc1be` and `origin/sprint/plot-runs-as-typescript` `d1127afe2`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
