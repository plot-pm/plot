## Implementation brief — a-fleet-implements-a-plan-from-a-planning-repository (Source)

- **Plan (canonical):** docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `feature/a-fleet-reads-plans-from-a-planning-clone` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is the first slice of the plan and carries the `<!-- spike -->` marker. Three slices wait on it: `a-slice-record-lands-in-the-planning-repository` and `the-board-shows-plans-from-the-planning-repository` wait directly, and the delivery and docs slices wait behind the record slice. Their branches reuse what this slice proves, so keep the seam small and named.

### What to build

Today a fleet reads plans only from its own repository. Measured case: `quatico/axsy-workspace` holds the plans and declares `Plan PRs: never`, while the code lives in `quatico/axsy-integrationlayer`, whose fleetd ran on 2026-12-01 with 3 agents. Its two Delivered plans were built in `quatico/axsy-portal` by hand, because no fleet in the code repository can see a plan in the planning repository.

This slice adds the read half only:

1. A `Plan source: <path to a local clone>` key in the code repository's `## Plot Config`. Absent key: behaviour is unchanged.
2. A plan store over that clone. fleetd fetches the clone's default branch each tick and reads plans at `origin/<default>` through `planStoreRef(refs, context, ref, planDir)` (`packages/domain/src/adapters/plan-store/plan-store-ref.ts:63`), with a `Refs` built for the clone and the planning repository's own `Plan directory`. `planStoreRef` is built over this repository's `Refs` at `packages/fleet/src/server/entry/registryd-main.ts:931`, `:1812` and `:1859`; the two inline `plans:` factories at `:3508` and `:3727` take the same shape. Those are the sites to route through one resolver that answers either the own store or the source store.
3. The fleet scan (`planDirectory`, `packages/fleet/src/shared/fleet-scan.ts:424`, used at `:452` and `:480`), `plot-fleet-scan.sh` and the pulse read the same plans, so the eligible set and `/plot-pulse` agree with fleetd. Check the shell scan's own plan-directory read and give it the same source; do not leave it reading `docs/plans/` of the code repository while fleetd reads the clone.
4. Native placement. The readers already pass this repository's `owner/repo` to `sliceForeignRepo` (`packages/domain/src/rules/slice-foreign-repo.ts`), which answers `null` for a line whose `owner/repo:` prefix or `owner/repo#N` reference names this repository. In the planning repository the same line is foreign; in the code repository it is native. A line that places no repository is **not** native in the code repository. No new line form is added.

Observable result: with the key, fleetd's eligible set holds a slice whose line starts with this repository's owner/repo prefix, and no slice whose line names no repository or another one. Without the key it equals today's.

### The decisions the plan settles — do not re-derive them

**The fleet runs in the code repository, not the planning repository.** Desk, claim, CI run, pull request, review and merge all live in the code repository. The reverse direction moves six steps across the boundary and keeps only the plan reads local; the plan counted six against two and chose the code repository. Do not build a fleet that cuts desks in a second clone.

**The source is a local clone path, not `owner/repo`.** Every reader here is a git reader. An `owner/repo` form needs a host read of plan files, and no port offers one. Do not add a host plan-file read.

**Plans are read at `origin/<default>` of the clone, never from its working tree.** The operator's checkout can hold an older or dirty plan text. fleetd fetches the clone at the cadence it uses for the plan store's own ref today and reads from the fetched ref only. A second fetch per tick is the one named risk (`[risk-two-fetches]`); do not add a faster cadence.

**An unreadable clone answers `unknown` and claims nothing.** A missing path, a clone with no `origin`, a failed fetch and an unparseable plan all read *not known*, never *no plans*. This is the repo's standing rule: absent is not false, and an empty answer read as "nothing to do" refused four fully-merged plans on 2026-08-27. Test it explicitly.

**`Plan source` on a repository that still holds its own unfinished plans refuses by name.** `quatico/axsy-integrationlayer` has six plans of its own today (one Delivered, four Approved, one Design). Declaring `Plan source` there must refuse while `docs/plans/` holds an unfinished plan (`[question-two-homes]`). Two plan sources in one fleet and a plan source on another machine stay out of scope.

**A short `#N` is never written for a planning-repository record.** That belongs to the Records slice, but the seam you build here must not prevent it: keep the planning clone's repository identity (`owner/repo` of the clone's remote, via `repoOfRemote`) available next to the store, so the next slice can write the long form.

**Plot is project-agnostic.** No `quatico/...` name appears in code, tests or docs outside fixtures that are plainly fixtures. The config key is the only coupling.

Layering holds: a controller calls the domain, the domain owns the port, the adapter reaches the world. The new store resolution is a domain-side choice over existing ports; it adds no `spawn` or `execFile` outside `adapters/` (the CI ratchet counts them). New functions are arrows.

### Done when

The plan's slice `tests:` line is the specification:

- With the key, fleetd's eligible set holds a slice whose line starts with this repository's owner/repo prefix and no slice whose line names no repository or another one.
- Without the key, the eligible set equals today's on the same fixture.
- An unreadable clone answers `unknown` and claims nothing.

Assertions a naive implementation would pass without:

- **A fixture whose own `docs/plans/` also holds an approved plan with a native line.** With the key set, only the source's plans count. Catches a union of both stores.
- **A source plan whose line names no repository.** It must stay out. Catches reading the planning repository's `Impl: other repo` as "build here".
- **The same line against a different `thisRepo`.** It reads foreign. Catches a native test that ignores the repository the fleet runs in.
- **A clone whose working tree differs from `origin/<default>`.** The ref wins. Catches a working-tree read.
- **A clone whose fetch fails.** The answer is `unknown`, and nothing is claimed or dispatched. Catches a silent fall-back to the own store, which would claim the wrong plans.
- **The key naming this repository's own path.** Refuse by name or answer unknown; do not read own plans twice.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add one changeset (description first, `bumps:` block last, `plan:` line inside the block). `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: if you touch `plot-fleet-scan.sh`, pay for growth in the same change, by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override. Do not edit the generated `board-server.mjs` bundle; `scripts/check-no-bundle-diff.sh` refuses it. Document the key where config keys are listed (`plot-init` and the helper table row if a script is added; `scripts/check-helper-table.sh` is the gate).

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line under `## Slices`.
- The `Started:` record is already booked with this brief. Do not write a second one.

### Scope guard

This branch owns: the `Plan source` config read, the plan-store resolver in `registryd-main.ts` and `fleet-scan.ts`, the shell scan's plan-directory read, and their tests. It does not touch: record writes (Records slice), auto-deliver (Delivery slice), board cards (Board slice), `skills/plot/SKILL.md` prose (Docs slice).

Other branches in flight in sprint `plot-builds-axsy`, checked at dispatch against the plans' `## Slices`:

- `bug/board-free-desks-unknown` and `bug/the-bitbucket-api-budget-reads-an-estimate` (plan `a-free-agent-reads-as-free-on-the-snapshot`): board snapshot and budget reading. No shared file expected.
- `bug/bitbucket-checks-read-build-statuses`, `bug/auto-deliver-refuses-a-restricted-default-branch` and the docs and run slices (plan `plot-runs-in-a-bitbucket-code-repository`): host checks and auto-deliver. `registryd-main.ts` is a large shared file, so rebase onto `main` before opening the PR and expect to resolve nearby hunks. `auto-deliver-refuses-a-restricted-default-branch` edits auto-deliver, which this slice does not.

If you find something the plan did not anticipate, report it rather than improvising outside scope. A spike exists to answer whether the approach works: if reading plans through a second `Refs` does not hold, say what failed and stop.
