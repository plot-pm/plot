## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Type: contract tests d)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/type-contract-tests-d` (base: the integration base `sprint/plot-runs-as-typescript`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`, opened with `plot-open-pr.sh`. Never a PR into `main`: the one PR into `main` opens only at Close.
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`. The plan intends a person to read the declarations of each typing slice before it merges into the base, because a `{}` or `unknown` annotation passes the gate and only review catches it.
- **Order:** Prepare (#4200), Specifiers (#4207) and Convert (#4215) are merged. This slice runs in parallel with `infra/bundles-target-node-22`, `infra/type-tools-corpus-and-shipped-scripts`, `infra/type-package-and-e2e-tests` and `infra/type-contract-tests-a`, `-b` and `-c`. `infra/typed-js-closed` waits on all of them.

### Base

`origin/sprint/plot-runs-as-typescript` exists (tip `09e25488b`, which holds the merge of #4215), so cut the branch from it and target it. If a dispatch reads the base as `main`, stop and report: the plan's own open mechanism is that a slice's base derives from where the plan file lives, and a plan that `main` holds reads as a `main` base.

### What to build

Remove 63 `test/reconcile` files from the `exclude` array of `scripts/tsconfig.node-ts.json` by making them typecheck with zero errors under `strict`. Measured on `09e25488b` on 2026-12-13: taking all 187 `test/reconcile` entries out of the array and running `tsc -p` reports **2,908 errors in 186 of them** (one file, `app-key-path.test.ts`, reads zero). The plan's figure (2,749) dates from 2026-12-08. **This slice's list holds 885 of those errors.**

**The four lists are cut by a rule, so the other three slices cut the same four.** The plan says the lists are balanced by error count and that `scan.test` is the sole member of one of them. Rule: list `a` is `scan.test.ts` alone (251 errors). Sort the other 186 files by error count descending, ties by path ascending. Give each file in turn to the list with the fewest errors so far among `b`, `c` and `d`, ties to the earlier letter. Result: `a` 1 file / 251 errors, `b` 60 / 886, `c` 63 / 886, `d` 63 / 885. **If a re-measurement at the start of your work moves a file between lists, keep this list.** The counts drift as other slices type shared helpers; the list does not move.

**List d (63 files, error count now):** `agent-settings-prompt.test.ts` (3), `app-key-path.test.ts` (0), `approve-batch.test.ts` (7), `approve-entry.test.ts` (14), `approve-in-session-same-branch.test.ts` (3), `approve-in-session.test.ts` (12), `approve-record-outside-comments.test.ts` (1), `automation-spectrum.test.ts` (7), `boardctl.test.ts` (11), `budget.test.ts` (19), `bundle-commit-gate.test.ts` (7), `charter-reaches-launch.test.ts` (6), `ci-tiers.test.ts` (33), `commitrecord.test.ts` (14), `config.test.ts` (1), `context.test.ts` (3), `contract-half.test.ts` (8), `controller-gate.test.ts` (5), `count-master-diagnosis.test.ts` (10), `deferred-keeps-branch.test.ts` (2), `deliver-release.test.ts` (13), `deliverable-search.test.ts` (1), `dispatchwaits.test.ts` (55), `fixed-answers-once.test.ts` (16), `fleet-cap-raise.test.ts` (3), `fleet.test.ts` (76), `fleetsubject.test.ts` (24), `fleetunapproved.test.ts` (2), `free-window.test.ts` (1), `host-commit-status.test.ts` (134), `installed-plugin-docs.test.ts` (1), `local-checks.test.ts` (7), `log-pulse-walk.test.ts` (3), `loop-prompt-launch.test.ts` (1), `main-checkout-gate.test.ts` (31), `mergequeue.test.ts` (8), `moved-worker-pid.test.ts` (3), `needs-design-entry.test.ts` (2), `openpr.test.ts` (12), `pid-reuse.test.ts` (19), `plot-idea-shape.test.ts` (1), `reap-agent-liveness.test.ts` (6), `reap-log.test.ts` (10), `reap-merged-pr.test.ts` (5), `reaper.test.ts` (2), `release-validate-relay.test.ts` (4), `review-writer.test.ts` (51), `sandbox-scrubs-repo-root.test.ts` (5), `scan-double-link.test.ts` (14), `scan-index.test.ts` (23), `scan-temp-counts.test.ts` (4), `scan-unread-headings.test.ts` (3), `scan-unread-waits.test.ts` (9), `section-20-reads-section-3-evidence.test.ts` (1), `session-id.test.ts` (10), `spawn-contract-gate.test.ts` (2), `state-declaration-gate.test.ts` (2), `temp-paths-gate.test.ts` (1), `tmp-helper.test.ts` (27), `undeliver-two-format-scan.test.ts` (3), `worker-start.test.ts` (5), `workerloop.test.ts` (103), `workerprompt.test.ts` (16).

Error families and recipes are the plan's: annotate a `let x = null` declaration and guard at use for `TS18046`; mark trailing parameters optional where the body already checks them for `TS2554`; give a string-indexed object a `Record<string, T>` type for `TS7053`; one shared `errorMessage(e: unknown)` helper for a `catch (e)`, not inline casts; a narrow `type` per `JSON.parse` fixture, named for what it holds. Check for an existing `errorMessage` helper before you write one: three other slices write the same one, so a helper another slice already merged is the one to import.

**Heavy files.** `host-commit-status.test.ts` (134), `workerloop.test.ts` (103), `fleet.test.ts` (76), `dispatchwaits.test.ts` (55) and `review-writer.test.ts` (51) hold 419 of the 885. Start with them: one declaration there clears dozens of errors.

**Shared helpers.** A test in your list may import a helper that another list owns, and that helper's types decide what your call sites report. The owner of the file types it. If a call site in your list reports an error that only the owner's helper can fix, report it in the PR body and leave the helper alone. `host-commit-status.test.ts` and `review-writer.test.ts` also import shipped scripts, which `infra/type-tools-corpus-and-shipped-scripts` types: expect their counts to fall when that slice merges, and merge the sprint branch before you start them.

### Settled decisions — do not re-derive

- **`.ts`, not `.mts`, and relative imports name the `.ts` file.** Max chose "ext ts" and "specifiers in". `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier in a `.ts` file.
- **A converted file carries no `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` or `as any`.** `scripts/check-js-allowlist.sh` refuses them by grep. The count is zero, not a ratchet. A `{}` or `unknown` annotation that only silences an error passes the grep, so do not write one.
- **Adding types to an existing `function` declaration is passing through: it stays a declaration.** A function whose body you rewrite becomes an arrow. No gate enforces this outside `packages/domain/src/`, so a reviewer applies the unit-is-the-function test.
- **A typing commit changes no behaviour.** An assertion, a spawned command, a fixture string and a test name stay as they are. If a guard changes which branch a test takes, say so in the PR body.
- **The bundles under `skills/plot/scripts/board/` are generated and never committed** (E1). `scripts/check-no-bundle-diff.sh` refuses them in a PR.
- **The ratchet is one shared file.** Each typing slice edits only its own entries of the `exclude` array, so merge conflicts there are line-local. Delete an entry only when its file reads zero errors, and keep the array sorted as you found it. `app-key-path.test.ts` reads zero errors now: delete its entry first.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; a function you write is an arrow.

### Done when

The plan's slice line is the specification: the 63 files typecheck with zero errors and leave the exclude array, and the tests of those files pass. Lifted assertions, each with what a naive implementation would miss:

- **`pnpm typecheck` reports 0 errors**, and the exclude array holds none of the 63 paths. Catches a file typed but still excluded, and one removed from the array that is still red.
- **The three package typechecks stay at 0:** `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, `pnpm run typecheck` for the board and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .`. Some test files in `test/reconcile` are imported by package tests, so a changed signature can turn a package typecheck red.
- **The tests of your 63 files pass, run file by file, never as a glob over `test/reconcile`.** `node --test test/reconcile/<file>.test.ts`, a few at a time. Each runs real processes, and CLAUDE.md records 53 concurrent `node --test` processes taking a machine down. Start with the five heavy files and with a sample of the rest; the full set runs in the slice PR's CI. Catches a typing edit that changed a test's behaviour, such as a `!` that now throws where `null` used to flow.
- **`git diff` over the 63 files shows no changed string literal outside a type position.** Catches an edit to a fixture, a message or an asserted regular expression.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. It reads the change against the sprint base. The suites in the `CI suites` key run in the slice PR's CI, and a failure there comes back as a correction. **Do not run `test:e2e` locally,** and do not run `test/reconcile` in full. Run `scripts/check-shell-lines.sh pr`: this slice touches no `.sh` file, so it adds no lines. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `./scripts/check-changeset-packages.sh` clean) that says the contract tests of list d are typed.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. The PR targets `sprint/plot-runs-as-typescript`. In the PR body, state the base, the error count before and after, the tests you ran, and each declaration you wrote that is wider than the value it types, with the reason. Push the first real commit as soon as it exists, and merge `origin/sprint/plot-runs-as-typescript` before the PR opens and when it reports a conflict.

### Scope guard

This branch owns the 63 files of list d and their entries in the `exclude` array of `scripts/tsconfig.node-ts.json`, plus a shared type helper that only list d's files use, plus the changeset.

It does not own:

- `infra/type-contract-tests-a` (`scan.test.ts`), `-b` and `-c`: every other `test/reconcile` file, including the helpers.
- `infra/type-tools-corpus-and-shipped-scripts`: `scripts/`, `packages/domain/corpus`, the build files and the nine shipped scripts. Its branch edits `packages/board/build.ts` and `packages/fleet/build.ts`, which you do not touch.
- `infra/bundles-target-node-22`: the esbuild `target`, the launcher check and the Node 22.18 job.
- `infra/type-package-and-e2e-tests`: `packages/*/test` and `test/e2e`.
- `infra/typed-js-closed`: the empty array, the docs and the `.mjs` half of every dual glob.
- Anything under `skills/plot/scripts/`, `packages/*/src` and the `.tsx` files.

Verified at dispatch on `origin/main` `c9b2df7c3` and `origin/sprint/plot-runs-as-typescript` `09e25488b`: `infra/bundles-target-node-22` and `infra/type-tools-corpus-and-shipped-scripts` exist on origin; no `infra/type-contract-tests-*` branch exists yet.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
