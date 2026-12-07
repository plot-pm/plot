# Estate juror — plot-runs-as-typescript-on-node-26

Position: amend

Read at `dfa84301a` in this worktree. Lens: does the estate already hold what the plan builds, and do its counts recount.

## Claims the repository contradicts

- **The adopter floor of 22.18 collides with an existing exact-major pin that already ships to adopters.** `packages/domain/src/rules/node-pin.ts:13-17` says "The pin is an exact major and not a floor: a higher major refuses as a lower one does". `packages/fleet/src/server/entry/worker-start.ts:5,75,94-107` applies it against Plot's own `.nvmrc`, and `skills/plot/scripts/plot-fleetctl.sh:1037-1047` says `.nvmrc` "ships in the plugin" and refuses any other major. So an adopter who runs the fleet already needs exactly Node 26, not "20 or newer". The plan's Node 26 audit (line 85) treats `node-pin.ts` only as this machine's problem. The adopter-floor answer, the "breaking change from 20" changeset (line 120) and the Changelog line 16 do not take this into account. The plan must say whether the pin becomes a floor or whether the 22.18 floor covers only the non-fleet scripts.
- **The proposed "one shared check" for the floor would duplicate existing version readers.** These already exist: `node-pin.ts` (`nodePin`), `rules/stack.ts:373-401` (`nodeMajor`, the stack reading), `skills/plot/scripts/plot-board-probe.sh:19,98-120,507` (`node_floor` from `.nvmrc`), and `plot-fleetctl.sh:157-165` (`pinned_major`). The Runtime slice (line 192) does not name any of them.
- **"No hand-written JavaScript file imports `packages/*/src` source except those … exactly 3 files" (line 32) is false.** Hand-written `.mjs` files that import a `.ts` module directly:
  - `packages/domain/test/fixtures/bounded-run-group-standin.mjs:49-50`
  - `packages/domain/corpus/record-bb-ledger.mjs:406` (`bb-ledger-file.ts`)
  - `packages/fleet/test/census/census-gate.mjs:31` (a static import of `./census-report.ts`)
  - `test/reconcile/corpus-pin-shared-repo.test.mjs:25-26` (`pin-clone.ts`)
  - `test/reconcile/spawn-contract-gate.test.mjs:120-121` (`rules/spawn-contract.ts`)
  - `test/reconcile/state-gate.test.mjs:206-207` (`board/src/server/entry/ladder.ts`)
- **"Not achievable … running the TypeScript source by `node`" (line 216) is contradicted by the estate.** `node` already runs leaf source modules whose relative imports are type-only:
  - `scripts/check-changeset-packages.sh:79-88` imports `packages/domain/src/rules/changeset.ts` from a heredoc. Its comment at `:33-35` says "seven scripts already do".
  - `skills/plot/scripts/plot-release-refs.sh:157` imports `rules/reapable.ts`, whose three relative imports are all `import type` (`reapable.ts:1-3`).
- **The plan still contradicts its own Q4 answer.** "No `.js`→`.ts` specifier rewrite" (line 142) and "Not achievable … 2,036 files with `.js` specifiers; Q4" (line 216) remain after Q4 was answered *in* (line 156).

## Counts recounted

- **These counts match:**
  - 406 tracked `*.mjs`/`*.js`. 89 under `skills/plot/scripts/board/`. 89 `-merge` file lines in `.gitattributes` (the 90th match is a comment).
  - 317 hand-written files: 230 `test/reconcile/*.test.mjs` plus 4 helpers, 33 board, 7 fleet, 3 domain test, 11 e2e, 8 `scripts/`, 3 build tools, 7 corpus, 9 shipped scripts, 1 mod helper, 1 CJS file.
  - 74 `target: 'node20'` sites in `packages/board/build.mjs` and 1 in `packages/fleet/build.mjs:35`.
  - `setup-node` steps: 11 in `ci.yml`, 2 in `release.yml`, and 1 in `build-bundles.yml` that reads `.nvmrc`.
  - 73 `.tsx` files in `packages/board/src/app`, plus `mods/plot-follow/hooks/follow.tsx`.
  - The 3 shell callers of the shipped scripts: `plot-host.sh:4227,5718-5720`, `plot-push-main.sh:118-131`, `plot-quiet-stretch.sh:175`.
- **The specifier counts disagree inside the plan.** Line 32 says "2,036 of about 2,430". Line 132 says "2,043 of 2,436". At HEAD: 2,434 tracked `.ts`/`.tsx` files, of which 2,043 hold a quoted relative `.js` specifier, and 6,266 such strings.
- **The inventory and the plan disagree on the error totals.** `docs/inventories/2026-12-05-js-to-ts.md` line 5 says "9381 → 4085". The plan says 9,296 + 112 = 9,408 raw (line 42) and 4,063 + 49 = 4,112 after the fix (line 43).
- **The inventory and the plan describe two different allowlist gates.** The inventory says `check-js-allowlist.sh` "fails when a tracked JS file is not in an allowlist", which is an allowlist file. Plan line 116 describes a merge-base comparison that "stores no number". The slice must pick one design.
- **The reach of the shipped-script rename is larger than the plan states.** Line 118 says "9 renames, 4 import specifiers, 3 shell callers, and the adapters, gates and README rows". Outside the bundles, 120 tracked files name a shipped `plot-*.mjs`: 10 under `packages/*/src` and 17 test files.

## Gaps a slice cannot be built around

- **About 25 heredoc and `node -e` JavaScript sites are outside the scope and the gate.** They sit in 12 tracked `.sh` files (`git grep -E "node (--input-type=module )?- <<|node --input-type=module|node -e"`). "Every hand-written JavaScript file" (line 3) does not say whether this embedded JavaScript is in scope. `check-js-allowlist.sh` sees only tracked files by extension, so it cannot refuse a new heredoc.
- **The Convert slice's reference sweep leaves out a tracked list that names the tests.** `scripts/contract-halves.txt` holds 117 lines, 106 of which name a `test/reconcile/*.mjs` path, and `scripts/contract-half.sh:32` and `ci.yml:1218` read it. The sweep (line 197) names `contract-half.sh` but not this list, and the plan mentions it 0 times. A rename that misses it moves those files back to the cksum split with no error. Other places also name `.test.mjs`: `packages/domain/test/local-checks.test.ts` (35 lines), `ci-selection.test.ts` (23) and `refs-git-local-checks.test.ts` (7).

## What the estate confirms does not exist yet

- **No gate refuses the things the plan wants refused.** No `scripts/check-*.sh` or workflow refuses new `.mjs`, relative `.js` specifiers, `@ts-ignore`/`@ts-nocheck`/`@ts-expect-error` or `as any` (grep over `scripts/*.sh` and `.github/workflows/*.yml`: 0). No ESLint or Biome config is tracked.
- **The planned config files are absent.** There is no root `tsconfig` (only the three `packages/*/tsconfig.json`), no `.git-blame-ignore-revs`, and no `"type"` field in the root `package.json` other than `repository.type`. `allowImportingTsExtensions` and `rewriteRelativeImportExtensions` appear in no tsconfig.
- **`packages/board/tsconfig.json` lists `build.mjs` in `include` and has no `allowJs`.** This is as line 56 says.
- **Sprint-base precedent exists for `[question-shape]`.** `refs/heads/sprint/plot-describes-itself` and five `refs/plot/reaped/sprint/*` refs are present. They do not show that a non-sprint base works.
- **No sibling plan duplicates this plan.** `the-changelog-functions-carry-no-nul` edits the E2 file and adds a scan of `.changeset/*.js`, which is compatible with a `.changeset/package.json`. Sibling slices that add new `test/reconcile/*.test.mjs` files are drift the codemod must catch, for example `bookkeeping-commits-leave-main-settled` with `ci-push-paths-ignore.test.mjs`. Release 2.42.0 holds no plan about Node or TypeScript.

## Not verified

- **The prep branch is not in this clone.** `infra/typed-js-config` at `207ae724c` is not here: `git cat-file -t 207ae724c` reports "Not a valid object name", and no ref matches. Its claimed contents (9 plus 8 contract tests, 495/495 gate tests, `typecheck:node-ts` at 0 errors) are unverified.
- **The inventory's generator is not tracked.** The inventory says "generated by script", and no tracked script produces it.
- **The measurements were not rerun.** This covers the error measurements, the `inferFromUsage` figures and the byte-identical bundle check. All three were scratch-copy runs.
