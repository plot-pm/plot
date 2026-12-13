## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: Close)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/typed-js-closed` (base: `sprint/plot-runs-as-typescript`, the integration branch)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`; when it merges and the base is green, the one conversion PR opens from the base into `main`
- **Review of the code:** the plan's `Review: pr` and the repository's `Auto-review`; a person reads the doc wording and the changeset
- **Order:** this slice is last. It waits on Runtime (`infra/bundles-target-node-22`) and on all six typing slices (`infra/type-tools-corpus-and-shipped-scripts`, `infra/type-package-and-e2e-tests`, `infra/type-contract-tests-a` to `-d`). Nothing waits on it except the one PR.

### What to build

Remove the scaffolding the conversion needed and make the prose say what is true after it. Convert filled the `exclude` array of `scripts/tsconfig.node-ts.json` (about 250 entries); each typing slice deleted its own entries. This slice proves the array is empty, deletes it, and removes the dual `.mjs`/`.ts` globs that Prepare added so both extensions ran side by side. The failure it prevents: a conversion pull request that opens with a ratchet still in `tsconfig`, a `.test.mjs` glob that collects nothing, and docs that tell an adopter `.mjs` and Node 24.

Concretely:

1. **Empty the ratchet.** Confirm the `exclude` array holds no converted file (`grep` the array; the plan's check is a grep). Remove the array and any text that explains it. If an entry remains, do not delete it to pass: the owning typing slice has not finished, so stop and report which slice and which file.
2. **Remove the `.mjs` half of every dual glob** that Prepare added: `package.json` scripts, `ci.yml`, `scripts/contract-half.sh`, `local-checks.ts`, `packages/board/package.json` and `packages/fleet/package.json` test globs, and the `Local checks` and `CI suites` keys in `CLAUDE.md` (which `ci.yml:98-101` reads). Collect `.test.ts` only.
3. **The allowlist gate has no test file left to allow.** Remove from `scripts/check-js-allowlist.sh` any exemption that existed only so `.test.mjs` files could stay. The gate keeps its two real exemptions: `skills/plot/scripts/board/` (E1, the 91 generated bundles) and `.changeset/changelog-functions.js` (E2).
4. **Say `.ts` and the floor in the prose:** `CLAUDE.md` (Testing, `Local checks`, `CI suites`), `AGENTS.md` (regenerate with `./scripts/check-agents-md.sh --write`; never edit it), `skills/plot/scripts/README.md`, `docs/definition-of-done.md` and the adoption guide. The floor is **22.18 for the shipped scripts and bundles**; dispatch and the fleet keep refusing any major but `.nvmrc`'s (`node-pin.ts`, `worker-start.ts`, `plot-fleetctl.sh`), and the prose says so. "Adopters need 22.18" is true for part of the product only.
5. **A changeset** that names the skills it touches, with the description first and the `bumps:` block last.

### Settled decisions — do not re-derive

- **The ratchet is a tsconfig `exclude` array and never reaches `main` filled.** There is no `scripts/ts-pending.txt`; a tsconfig cannot read a text file. Close requires the array empty, and removes it.
- **The gate stores no list.** `check-js-allowlist.sh` compares against the merge base. Do not add an allowlist file.
- **Exclusions stay (E1 to E4).** The 91 bundles stay `.mjs`; `.changeset/changelog-functions.js` stays `.js` (whether the changesets loader accepts `.cts` is unmeasured and a failure aborts the release); the 73 `.tsx` files stay; heredoc JavaScript in `.sh` files stays and the gate cannot see it. Do not convert any of them. A PR may not carry a generated bundle (`scripts/check-no-bundle-diff.sh`).
- **The floor is narrowed (`[question-adopter-node-pin]`, "ts pin keep").** Docs must not say "everything runs on Node 22.18". They say the shipped scripts and bundles do.
- **A revert is exempt from the gate**, recognised by every commit subject beginning `Revert "`. Do not change that rule. A released floor raise is forward-fix only.
- **No `any` and no suppression comments** (`@ts-nocheck`, `@ts-ignore`, `@ts-expect-error`, `as any`). A `{}` or `unknown` annotation that passes the typecheck is a review matter; if you see one in a file you touch, report it.
- **Rules this repo keeps re-learning:** absent is not false; branch on exit codes, not on whether stdout is empty; arrow functions in any new TypeScript; never hand-edit `AGENTS.md` or a plan's `State:` line.

### Done when

The plan's Close line is the specification: the `exclude` array is empty and removed, the `.mjs` half of every dual glob is removed, the gate has no test file left to allow, the named docs say `.ts` and the floor, a changeset names the skills touched, and **the integration branch passes `pnpm typecheck` (which runs the new config) and every check `plot-local-checks.mjs` prints**. Lifted assertions, each with what it catches:

- `pnpm run typecheck:node-ts` and `pnpm typecheck` report 0 errors with no `exclude` array. Catches an array emptied by deleting the config instead of the entries.
- `git ls-files '*.js' '*.mjs' '*.cjs'` outside `skills/plot/scripts/board/` lists only `.changeset/changelog-functions.js`. Catches a converted file that was missed.
- A `.test.ts` in `test/reconcile` is still collected by `pnpm run test:contracts`, `contract-half.sh` and the suites selection that reads `CI suites` after the `.mjs` globs go. Catches removing the wrong half of a dual glob.
- `scripts/contract-halves.txt` names no `.mjs` path. Catches the silent fall-back to the checksum split.
- `changeset status` runs and `require('./.changeset/changelog-functions.js')` still loads. Catches damage to the E2 file or to `.changeset/package.json`.
- `grep -rn '\.mjs' CLAUDE.md skills/plot/scripts/README.md docs/definition-of-done.md` names only the generated bundles. Catches stale prose.
- `./scripts/check-agents-md.sh` is clean after regeneration, and `scripts/check-shell-lines.sh pr` is clean (this slice adds no shell under `skills/`; growth would have to be paid for in the same change).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; it reads the base from the branch, so its first line names `sprint/plot-runs-as-typescript`. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` and do not run the full `test/reconcile` suite locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Merge the base (`origin/sprint/plot-runs-as-typescript`) before the PR opens; the base merges `origin/main` daily. Opening the one conversion PR from the base into `main` is a separate act for a person after the base is green; this slice does not do it.

### Scope guard

This branch owns: `scripts/tsconfig.node-ts.json`, `scripts/check-js-allowlist.sh` and its test, the glob lines in `package.json`, `ci.yml`, `scripts/contract-half.sh`, `local-checks.ts`, `packages/board/package.json` and `packages/fleet/package.json`, `scripts/contract-halves.txt`, `CLAUDE.md`, the regenerated `AGENTS.md`, `skills/plot/scripts/README.md`, `docs/definition-of-done.md`, the adoption guide, and a changeset.

Not this branch: typing any file (a red file belongs to its typing slice), the `node22` build target and the Node 22.18 job (`infra/bundles-target-node-22`), `scripts/check-ts-specifiers.sh` (Specifiers), `node-pin.ts`, `worker-start.ts`, `plot-fleetctl.sh`, and anything under `skills/plot/scripts/board/`.

Other branches in flight on these files: the typing slices and Runtime edit the same `tsconfig` and config files until they merge, which is why this slice starts last. If one has not merged, stop and report it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
