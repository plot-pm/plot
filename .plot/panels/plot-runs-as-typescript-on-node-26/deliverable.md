# Deliverable lens — plot-runs-as-typescript-on-node-26

Position: amend

## Claims the repository contradicts

- The slice count is wrong. Approach (line 94) says "One plan, ten slices". `## Slices` lists 11 branches: Prepare 1, Specifiers 1, Runtime 1, Convert 1, Type 6, Close 1.
- The plan contradicts itself on the specifier rewrite. Q4 is answered "In" (line 156), and the Specifiers slice exists (line 187). Line 32 still says "the plan leaves it out", and Notes line 216 says running TS source is "Not achievable, and not attempted … (Q4)".
- The plan says three places use the loader. Line 32 names `ts-strip-loader.mjs` and "two stand-ins", and the Specifiers slice removes "the two stand-ins' reliance on it". Four test files load it: `packages/domain/test/bounded-run-late-signal.test.ts:21`, `bounded-run-group-stop.test.ts:21`, `plan-store-ref.test.ts:202` and `packages/fleet/test/unit/registryd-stage-dirs.test.ts:12`.
- Two slices claim the loader for opposite outcomes. The Specifiers slice deletes `ts-strip-loader.mjs`. The inventory (`docs/inventories/2026-12-05-js-to-ts.md:57`) converts the same file to `ts-strip-loader.ts` in `type-package-and-e2e-tests`. The 315-file count and the Convert codemod still include it.
- The error totals do not match the inventory. The plan table (line 42–43) gives 9,296 + 112 = 9,408 raw and 4,063 + 49 = 4,112 after the auto-fix. The inventory's own column totals (`docs/inventories/2026-12-05-js-to-ts.md:5`) are 9,381 → 4,085.
- `pnpm typecheck` does not run the new config. Line 72 says "`pnpm typecheck` runs it", and the Close slice's check is "passes `pnpm typecheck`". Root `package.json:17` runs only `pnpm --filter @plot-pm/board typecheck`. The Prepare slice names a separate `pnpm run typecheck:node-ts`. No slice wires `typecheck` to `tsconfig.node-ts.json`, so the Close check passes without checking the converted files.

## Slice order and dependency gaps

- Runtime depends on an artifact that Convert creates. Runtime sits before Convert and requires "the launchers that run a `.ts` file name Node 22.18". It also requires the Node 22.18 job "that runs the shipped scripts' tests". The nine shipped scripts are still `.mjs` (`skills/plot/scripts/plot-*.mjs`, 9 files) until Convert renames them and Type-tools types them. Runtime must move after Convert, or its check must not depend on `.ts` launchers.
- Prepare and Specifiers both claim the specifier gate. Prepare (line 183) adds "the gate against a new relative `.js` specifier … once the specifier rewrite has landed". Specifiers builds that gate as `scripts/check-ts-specifiers.sh` (line 187). Prepare lands first and is held until 2.42.0, so it cannot carry a gate that waits for a later slice. The gate needs one owner.
- No slice builds the `ts-pending.txt` exclusion mechanism. Line 104 says `tsconfig.node-ts.json` "excludes the files listed in `scripts/ts-pending.txt`". A tsconfig cannot read a text file, so something must generate the `exclude` list or a derived tsconfig. Prepare builds the tsconfig and does not mention `ts-pending.txt`. Convert only writes the list. No slice names the mechanism, so neither the Type slices' "leave `ts-pending.txt`" check nor the ratchet can run as written.
- Prepare's glob sweep misses the package test runners. Once Prepare lands, the gate refuses every new `.mjs` on `main`. Prepare collects `.ts` only for `test/reconcile` (package.json, ci.yml, contract-half.sh, local-checks.ts). `packages/board/package.json:50` (`node --test … test/*.test.mjs`) and `packages/fleet/package.json:18` (`node --test test/*.test.mjs`) stay `.mjs`-only. A new board or fleet node test written as `.ts` after Prepare would not run. Line 106 claims "every glob collecting `.ts`".
- The integration-branch base cannot be expressed. Every slice after Prepare targets the integration branch, but `[question-shape]` is open, and the plan carries no `Sprint:` field and no per-slice base. A dispatched worker on Specifiers, Runtime, Convert, Type or Close has no recorded base and would open its PR into `main`. That breaks "one pull request". Settle Q-shape, or record the base, before approval.
- The Specifiers slice has no recorded target. `[question-specifiers-pr]` is open, so the slice does not say whether it lands on `main` (a second exception to "one PR") or on the integration branch. Its order relative to Prepare's gate and to the Convert codemod depends on that answer.
- The contract-test ranges are undefined. Slices b, c and d say "the next range". Slice c says `scan.test` "goes here by itself", but alphabetic ranges cannot isolate an `s` file. The inventory defers the split: "assigned when the slice is cut" (line 5). The check is runnable only once each branch names its files.

## Checks that cannot be run as stated

- The Specifiers check includes "the suites unchanged". That covers `test:e2e` and the full contract suite, which CLAUDE.md (Testing) reserves for CI. The check is runnable only by a push.
- The Type-tools check is "`pnpm build:board` builds the same bundles byte for byte". The plan measured (line 134) that the minified build changes names under unrelated source edits (37 of 90 files). The check names neither `minify: false` nor a baseline, so the slice cannot read pass or fail without that rule.
- The Convert check tests only a sample. It is "the tests … still run (`pnpm test:board` and the contract tests selected by `plot-local-checks.mjs`)". After the `inferFromUsage` pass, only 2 of 315 files were run (line 227). Selection over 230 renamed tests selects about all of them, so the check is the full contract suite under another name.

## Changelog vs slices

- The Changelog omits three things the slices build. The Specifiers slice rewrites 6,266 specifiers in 2,045 `.ts` files, removes the loader and adds a gate. The Runtime slice adds a Node 22.18 CI job. Root `package.json` gains `"type": "module"`, and `.changeset/package.json` is new; adopters see that file through the plugin root, as line 98 notes.
- The Changelog's gate line ("refuses a new tracked JavaScript file outside the generated bundles") leaves out the E2 and mod-helper exemptions that the gate's design (line 116) grants.

## builds: markers

- The Prepare marker is accurate for what it names. It omits `scripts/tsconfig.node-ts.json` and `.changeset/package.json`, which are optional to list.
- The Specifiers marker (`scripts/check-ts-specifiers.sh`) conflicts with Prepare's claim to the same gate (see above).
- The Runtime marker says "nothing nameable", but the slice builds a shared Node floor check and a Node 22.18 CI job. Both are nameable deliverables.
- Convert has no marker, but it creates `scripts/ts-pending.txt`. Close, which deletes it, also has none. Markers are optional (`skills/plot/scripts/plot-plan-meta.sh:147–151`), so this is not an error.

## Verified as stated

- 406 tracked `.mjs`/`.js` files. 89 bundles under `skills/plot/scripts/board/`, matching the 89 `-merge` lines in `.gitattributes`; the 90th match is the comment on line 8.
- `test/reconcile` holds 230 tests and 4 helpers. 11 e2e files. 8 `scripts/*.mjs`. 7 corpus files.
- `packages/board` holds 35 JS files: 33 tests, `build.mjs` and `vendored-helpers.mjs`.
- Build sites: `'node20'` appears 74 times in `packages/board/build.mjs` and once in `packages/fleet/build.mjs`.
- Setup-node: `ci.yml` has 11 steps and `release.yml` has 2.
- `plot-dispatch.sh:2086` reads "needs node 20 or newer". The "Node 24" comments sit at `release.yml:78`, `check-changeset-packages.sh:34` and `packages/fleet/src/server/entry/fleet-size.ts:17`.
- The 9 shipped scripts, `.changeset/changelog-functions.js` and `mods/plot-follow/bin/follow.mjs` exist as named.

## Not verified

- I could not inspect the prepared Prepare content. Commit `207ae724c` and branch `infra/typed-js-config` are absent from this repository's object store (`git cat-file`: "Not a valid object name"; no ref matches `typed-js`). The claims about it (9 + 8 contract tests, 495 of 495 gate tests, 0 errors) are unverified.
- Not verified here (no runs, no installs): the Node 22.18 floor, `changeset` loading under root `"type": "module"`, `sprint/*` base handling for a non-sprint branch, the minify-stable build, and the error counts.
