# Contradiction juror: plot-runs-as-typescript-on-node-26

Position: amend

Subject: `docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md` (line numbers below refer to it unless a path is given).

## Contradicted by the repository or by CLAUDE.md

- **Adopter floor 22.18 contradicts the shipped Node pin.** Line 151 (Q1) and line 16 give adopters Node 22.18 or newer, and the Runtime slice (line 192) makes `plot-dispatch.sh` name 22.18. However, the shipped bundle `plot-worker-start.mjs` refuses every major other than `.nvmrc`'s: `startWorker` returns code 1 when `!pin.ok` (`packages/fleet/src/server/entry/worker-start.ts:75-84`), `nodePin` is an exact major "and not a floor" (`packages/domain/src/rules/node-pin.ts`), and the plugin install ships `.nvmrc` at its root (`test/reconcile/dispatch.test.mjs:5204-5206`). CLAUDE.md:638 states the same: "the fleet helpers read `.nvmrc` and refuse a different major". So an adopter on Node 22 cannot dispatch, and the plan's audit (line 85) marks `node-pin.ts` as "yes" without saying this. The plan must either scope the 22.18 floor to the non-fleet scripts or change the pin. The Q8 job (line 160) cannot smoke `plot-worker-start.mjs` on 22.18 as long as the pin stays.
- **Domain and board package typechecks go red at the Convert slice, outside the ratchet.** The ratchet `scripts/ts-pending.txt` excludes files from `scripts/tsconfig.node-ts.json` only (line 104). `packages/domain/tsconfig.json` includes `src`, `test` and `corpus`, and `packages/board/tsconfig.json` includes `build.mjs`. CI runs both (`.github/workflows/ci.yml:2574-2578`). When the 7 corpus recorders (164 errors, line 55), the 3 domain fixtures and `build.ts` (97 errors, line 56) are renamed, they enter those package typechecks with no exclusion. The plan names no step that keeps those jobs green between `infra/js-renamed-and-autotyped` and the typing slices.
- **`pnpm typecheck` does not run the new config.** Line 72 says "`pnpm typecheck` runs it", and the Close slice (line 210) uses `pnpm typecheck` as its pass condition. The root `package.json:17` defines `typecheck` as `pnpm --filter @plot-pm/board typecheck`, and the prep slice (line 183) names a different script, `pnpm run typecheck:node-ts`. No slice states that the root `typecheck` script changes.

## Contradicted by a sibling plan

- **The prep gate refuses a new test file that a sprint sibling adds.** `bookkeeping-commits-leave-main-settled` (Approved, sprint `plot-runs-axsy-unattended`, Could tier) creates `test/reconcile/ci-push-paths-ignore.test.mjs (new)` (`docs/plans/active/bookkeeping-commits-leave-main-settled.md:100`). That file is not on `main` yet (`git ls-tree origin/main` finds nothing). If that slice lands after the prep pull request, `check-js-allowlist.sh` refuses it (line 116). The plan names no sibling that adds `.mjs` files and no rule for one still in flight. Could-tier items can miss the 2.42.0 cut.
- **`the-changelog-functions-carry-no-nul`** edits `.changeset/changelog-functions.js` and widens a NUL test to `.changeset/*.js`. The two plans do not contradict each other: E2 keeps the file `.js`, and the new `.changeset/package.json` is not a `.js` file. The repository does not show an ordering dependency.
- **`the-controller-gate-arm-is-a-domain-rule`** takes "the existing gate tests (`test/reconcile/*gate*.test.mjs`) pass unchanged" as its proof. That proof only holds before the Convert slice renames those tests. It does not conflict if the sibling lands in the sprint, before 2.42.0.
- **`the-shell-runs-on-an-adopter-machine`** has no overlap with this plan's files. Both plans respect the `check-shell-lines.sh` ratchet.

## Internal contradictions

- **The slice count.** Line 94 says "ten slices". The Slices section lists eleven: Prepare 1, Specifiers 1, Runtime 1, Convert 1, Type 6, Close 1.
- **Specifiers: answered "in", but older text still leaves the rewrite out.** Q4 is answered In (line 156), and slice `infra/ts-specifiers-direct` (line 187) exists. These lines still say otherwise:
  - line 28 ("which this plan does not need")
  - line 32 ("the plan leaves it out")
  - line 130 ("not decided")
  - line 137 ("Max decides it with Q4")
  - line 142 (*Not done*: "No `.js`→`.ts` specifier rewrite, unless…")
  - line 216 ("Not achievable, and not attempted: running the TypeScript *source*… Q4"), which the specifier slice now attempts (it removes `ts-strip-loader.mjs`, line 135)
- **The specifier gate has two owners, and their order conflicts.** The Prepare slice adds "the gate against a new relative `.js` specifier… once the specifier rewrite has landed" (line 183). The Specifiers slice builds the same gate as `scripts/check-ts-specifiers.sh` (line 187). The prep pull request lands first (line 181), so it cannot wait for a rewrite that lands after it.
- **The mod helper.** Lines 3 and 26 state that one mod helper stays JavaScript. `[question-mod]` is still open, and its proposal is that the mod helper converts (line 176: "316 of 317 files").
- **The effort total omits a slice.** Line 218 adds Prepare, Runtime, Convert, Typing and Close into "15 to 20 working days". The Specifiers slice (1 to 1.5 days, line 136) is not in that total.
- **The drift figures disagree.** Line 105 says that after the prep PR "the only drift is edits to existing `.mjs` files", at about 40 files a week. Line 220 says "each day adds about 2 new files and about 6 touched ones to convert". After the prep PR, new files are born `.ts`.
- **Q7 is answered and unconfirmed at once.** Q7 is ticked `[x]` as answered (line 159) but is also "an interpretation, to be confirmed" ("242" read as the release, not PR 242).
- **The prep's glob list leaves out the selection keys.** Line 106 says the prep gives "every glob collecting `.ts`". The prep slice (line 183) lists `package.json`, `ci.yml`, `contract-half.sh` and `local-checks.ts`. CI's selection reads the CLAUDE.md `Local checks` key (`ci.yml:98-101`). That key and `CI suites` still say `test/reconcile/*.test.mjs` and `*gate*.test.mjs`, and only the Close slice (line 210) edits them. A `.test.ts` that `main` adds after the prep PR may not be selected or run until Close.

## Gaps against CLAUDE.md rules

- **The arrow-function rule.** CLAUDE.md says "a function you write or rewrite is an arrow" and "the unit is the function". The typing commits annotate signatures across 315 files. The plan does not say whether annotating an existing `function` declaration counts as passing through (stays a declaration) or as rewriting it (becomes an arrow). Reviewers will need that answer.
- **`check-shell-lines.sh`.** Line 120 adds a shared version check to the launchers. Neither line 120 nor slice `infra/bundles-target-node-22` names which shipped shell lines are removed to offset the added ones.
- **One pinned major.** Q8's Node 22.18 job is stated as an explicit exception (line 160), so it does not contradict CLAUDE.md. The pin conflict in the first finding remains.

## Verified as stated

- 406 tracked `.js`/`.mjs` files, of which 89 are in `skills/plot/scripts/board/`.
- The 317 hand-written files break down as the plan says: 234 in `test/reconcile` (230 tests), 33 board, 8 fleet (`build.mjs` plus 7), 7 corpus, 3 domain fixtures, 11 e2e, 8 `scripts/`, 9 shipped scripts, 1 mod helper and 1 `.js` file.
- 74 `target: 'node20'` sites in `packages/board/build.mjs` and 1 in `packages/fleet/build.mjs`, 75 in total. Lines 80, 192 and 216 agree.
- `ci.yml` has 11 `setup-node` steps at 26, and `release.yml` has 2.
- The 9 shipped scripts hold 4 `./plot-github-app.mjs` imports and have 3 executing shell callers (`plot-quiet-stretch.sh`, `plot-push-main.sh`, `plot-host.sh`).
- No vitest include collects a converted file.
- `.git-blame-ignore-revs` does not exist yet. The Specifiers slice creates it.

## Not verified

- Every claim about Node 22.18, 22.21.1 or 20.x runtime behaviour.
- The error counts (9,296 and 4,063).
- `inferFromUsage` coverage.
- `changeset` loading with root `"type": "module"`.
- `sprint/*` base handling for an integration branch that is not a sprint.
