## Implementation brief — plot-runs-as-typescript-on-node-26 (slice: infra/bundles-target-node-22)

- **Plan (canonical):** docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md on main, slice `infra/bundles-target-node-22`
- **Approved:** 2026-12-12, jwloka, plan-PR #3935 merged
- **Branch:** `infra/bundles-target-node-22` (base: `sprint/plot-runs-as-typescript`, **not** `main`)
- **Ends as:** one PR into `sprint/plot-runs-as-typescript`. The plan's one PR into `main` opens later, from Close.
- **Review of the code:** `Review: pr`. A person reads this slice's PR before it merges into the base.

**Order.** This slice waits on Convert (`infra/js-renamed-and-autotyped`), merged into the base as #4215 (`d1127afe2`), so the nine shipped scripts are `.ts` there. It shares its wave with the four typing slices and the two typing slices of test and tool files. Nothing waits on it except Close.

**The base is a sprint branch, and the plan sits on `main`.** The plan names no base, and a slice's base is derived from where the plan file lives, so tooling that derives it answers `main`. Cut the branch from `origin/sprint/plot-runs-as-typescript` and open the PR into it. If `plot-open-pr.sh` targets `main`, stop and report; do not retarget by hand and do not open the PR with `gh pr create`. The base is two commits behind `origin/main` at dispatch (measured 2026-12-13); merge `origin/main` into the branch before the PR.

### What to build

Adopters of the shipped scripts and bundles need Node 22.18, the lowest Node that runs `.ts` without a flag. Today the bundles are built for `node20`, so the build targets the wrong floor, and a Node 20 adopter who runs a shipped `.ts` script gets `ERR_UNKNOWN_FILE_EXTENSION`, which names nothing. Four changes close that:

1. **Build target.** Change esbuild `target` from `'node20'` to `'node22'`. Measured on the base at dispatch: 78 `target: 'node20'` lines in `packages/board/build.ts` and 1 in `packages/fleet/build.ts`, 79 in all. The plan says 75; the plan's count is stale. Grep for the count again before you edit and say what you found.
2. **One launcher check.** `plot-dispatch.sh` and every launcher that runs a shipped `.ts` file check the Node version once, in one shared place, and name "22.18" when they refuse. The callers today: `plot-host.sh` (`plot-merger-token.ts`, `plot-commit-status.ts`, `plot-bitbucket-commit-status.ts`), `plot-push-main.sh` (`plot-push-lock.ts`, `plot-push-writer-app.ts`) and `plot-quiet-stretch.sh` (`plot-quiet-stretch.ts`). The refusal text to replace is in `plot-dispatch.sh` near line 2022 on the base (`The bundle needs node 20 or newer.`); the plan says line 2086, which was the line on an older base.
3. **Corrected comments.** `skills/plot/units/com.plot-pm.fleetd.plist` and `plot-fleetd.service` say "absolute path to node 24"; `release.yml:78` says "Node 24 bundles an older npm"; `scripts/check-changeset-packages.sh:34`, `plot-dispatch.sh:1972` and `:2005`, `packages/fleet/src/server/entry/fleet-size.ts:17` and `packages/fleet/build.ts:80` say "Node 24". Correct what is now false; leave a sentence that records a measurement on a dated Node 24 run as written.
4. **The Node 22.18 CI job.** One job in `ci.yml` on Node 22.18 that runs the converted shipped scripts' tests and a smoke of every bundle except the ones that start a worker or the fleet. Proposed bound: `timeout-minutes: 10`, unmeasured; set it from the first run and say so in the PR.

The plan is canonical. This brief is orientation.

### Decisions the plan settles — do not re-derive them

**The floor is 22.18 for the shipped scripts and bundles only. The dispatch and fleet pin does not move.** `packages/domain/src/rules/node-pin.ts`, `packages/fleet/src/server/entry/worker-start.ts` and `plot-fleetctl.sh` (`pinned_major`) refuse any Node major other than `.nvmrc`'s 26, on an adopter's machine too. Max answered "ts pin keep" (2026-12-08). Do not turn the pin into a floor and do not edit those three files. The changeset must say that dispatch and the fleet keep the pin, so "adopters need 22.18" is not read as true for the whole product.

**The launcher check reuses one of the existing readers and adds no fifth.** The four that exist: `nodeMajor` (`packages/domain/src/rules/stack.ts:378`), `node_floor` in `plot-board-probe.sh` (`:120-131`), `pinned_major` in `plot-fleetctl.sh` (`:164`) and `node-pin.ts`. The first three read a major; the floor here is `22.18`, a minor, so check that the reader you pick can express it, and say which one you chose and why. A new inline `node --version | cut` in each launcher is the rejected shape.

**`check-shell-lines.sh pr` must be clean, and it stores no number and has no override.** It counts commands in shipped shell (`skills/**.sh`) against the merge base, so growth in `plot-dispatch.sh` or a launcher is paid for in the same change. A cheap way to pay is to ask the domain through a bundle, which leaves the shell shorter. Joining statements with `;` or `&&` or folding `fi` onto the line before pays nothing: the gate counts commands.

**`target: 'node22'` fixes the syntax esbuild may emit, not the APIs a bundle calls.** A bundle can compile for `node22` and call an API that exists only on Node 24 or 26, and it then fails on 22.18. Nothing in CI runs Node 22 today, so the floor is unverified until the new job runs. That is the reason the job exists (Max, Q8, "ci floor job"); it is the one exception to CLAUDE.md's "one pinned major, not a matrix".

**Do not expect the bundles to be byte-identical after the target change.** Specifiers and Convert were byte-identical because they changed no output. A lower target in esbuild can change emitted syntax. Build with `minify: false` before and after on the same base commit, diff the two output sets, and put the count of changed bundles and one example in the PR. A different bundle here is not a defect, and committing a rebuilt bundle is: a PR carries no generated bundle (`scripts/check-no-bundle-diff.sh`), and `main` builds its own after the merge.

**The smoke excludes `plot-worker-start.mjs`, `plot-fleetctl-start.mjs`, `plot-fleetd.mjs` and the `plot-fleetctl.sh` path.** They refuse Node 22 by the existing pin, and a job that fails for that reason reports a defect nobody can fix. Name the exclusion list in the job and in a test, so a new start bundle fails visibly and is not skipped silently. The base holds 94 `.mjs` files in `skills/plot/scripts/board/`; the plan counts 91 bundles. Count again, and say what the other three are.

**What a smoke must do is not settled, and it is yours to measure.** `node --check` parses and calls no API, so it does not catch the failure the job exists for. The smoke must execute each bundle far enough to reach its top-level imports and, where the bundle takes input, answer one call. Measure which bundles run with no arguments and which need input; do not claim "every bundle" for a job that parses them. State in the PR how many bundles ran and how many only loaded. `scripts/release-smoke.sh` and `scripts/check-bundle-resolution.sh` already exercise bundles; read both before you write a third.

**Absent is not false; read the exit code, not the emptiness.** A version check that cannot read `node --version` refuses with that reason, never as "too old". These rules are carried over from the estate and are broken by the first quick version check.

### Done when

The plan's slice line is the specification: `target` is `node22` at every build site; `plot-dispatch.sh` and the launchers that run a `.ts` file name Node 22.18 and check it once, in one shared place that reuses an existing reader and replaces the old refusal text; `check-shell-lines.sh pr` is clean; the fleetd unit comments and the stale "Node 24" comments are corrected; **the Node 22.18 job runs the converted shipped scripts' tests and a smoke of every bundle except the worker and fleet starts, and passes**; `pnpm build:board` and `pnpm test:board` pass on Node 26; the changeset names the adopter floor as a breaking change and says that dispatch and the fleet keep the `.nvmrc` pin.

Assertions a naive implementation passes without:

- **A test runs the launcher check under a Node below 22.18 and expects the refusal to name 22.18.** Without it the check can be dead code and every job on Node 26 still passes. Use an injected version string, as `nodeMajor`'s tests do; do not install Node 20 in the repository's tests.
- **The Node 22.18 job lists the files it ran, and the PR shows one failing run caused on purpose** (for example a bundle that calls a Node 24 API in a scratch branch). A job that has never failed has not been shown to be able to.
- **The job is wired into `validate`'s `needs:` or the plan says why not.** `ci.yml` says a `needs:` entry alone does not fail `validate`; the step `Require the selected jobs` does. A job outside both is a green check nobody reads.
- **The job is selected by `select`.** On a PR that changes none of its paths it must not run, and on a PR that changes `skills/plot/scripts/`, a build file or the job's own YAML it must. Read `select`'s path mapping and the `CI suites` key before you add a job.
- **The `node22` target does not leave a `node20` string behind in a gate.** Grep the repository for `node20` and `Node 20` outside generated bundles, plan history and release notes, and list each remaining hit with its reason.

Plus the repository's gates. Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints; its first line names the base, which must read `sprint/plot-runs-as-typescript`. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite, and do not run `test:e2e` locally.

The changeset: package `plot`, a description of 20 or more characters **first**, the `bumps:` block **last**, and the `'plot'` frontmatter level at or above the highest level in `bumps:` (`check-changeset-packages.sh` refuses otherwise). The plan expects `major` for the floor raise and says that the release process decides, so propose `major` and say why in the PR. A changeset may carry `plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md` in the same block. Adopters on Node 20 pin the plugin to 2.42.x or 2.43.x, the last releases that run on Node 20; the changeset says so.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan from a disposable worktree; never edit the plan by hand. Never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`.

### Scope guard

This branch owns: the `target` lines of `packages/board/build.ts` and `packages/fleet/build.ts`; the launcher check and its callers in `skills/plot/scripts/*.sh`; the unit-file and workflow comments named above; `.github/workflows/ci.yml` for the new job; its tests under `test/reconcile/`; and one changeset.

Other branches in the wave, so a collision is known now:

- `infra/type-tools-corpus-and-shipped-scripts` types `packages/board/build.ts`, `packages/fleet/build.ts`, `scripts/` and the nine shipped scripts. **Edit only the `target` literal in the two build files, and edit no line inside a shipped script**; its edits to the same files are declarations, and a wider edit here is a merge conflict there. Leave the `exclude` array in `scripts/tsconfig.node-ts.json` alone: each typing slice edits only its own entries.
- `infra/type-package-and-e2e-tests`, `infra/type-contract-tests-a` to `-d` edit test files; none edits `ci.yml`. If you add a test under `test/reconcile/`, it is born `.ts` and typed (the gate refuses a new `.mjs`), and it is a file the contract-test ranges do not list.
- `infra/typed-js-closed` (Close) removes the `.mjs` half of every dual glob after all of these merge. Do not widen a glob here.

Do not edit `node-pin.ts`, `worker-start.ts` or `plot-fleetctl.sh`, the E2 file (`.changeset/changelog-functions.js`) or any file under `skills/plot/scripts/board/`.

If you find something the plan did not anticipate, report it rather than improvising outside scope. Two are already known and open: the 79 versus 75 count, and whether `plot-open-pr.sh` accepts a sprint base for a plan that `main` holds (the plan says nothing has run that).
