## Implementation brief — a-fleet-implements-a-plan-from-a-planning-repository (Delivery)

- **Plan (canonical):** docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `feature/a-planning-repository-delivers-a-slice-built-elsewhere` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is the third slice of the plan. It waits on `feature/a-slice-record-lands-in-the-planning-repository`, which merged as #3834 on 2026-12-02, and that slice waited on `feature/a-fleet-reads-plans-from-a-planning-clone` (#3823). The Docs slice (`docs/a-code-repository-implements-a-planning-repository`) waits on this slice.

### What to build

Slices 1 and 2 let a fleet in a code repository read a declared `Plan source` clone and write its records there. Nothing yet delivers. With `Plan source` declared, the pulse already carries the clone's plans, and `planAutoDeliver` (`packages/domain/src/rules/auto-deliver.ts:288`) already names a source plan whose slices read `merged`. `runAutoDeliver` (`packages/fleet/src/shared/auto-deliver.ts`) then runs the delivery in the wrong place: every write it makes is rooted at `opts.repoRoot`, the code repository, which holds no file for that plan. Four places need the planning clone as their root for a source plan:

1. **The delivery.** `scriptsOf(opts).start(DELIVER_SCRIPT, [plan.slug], …)` runs `plot-deliver.sh` in the code repository. It must run in the clone's `root`, so `plot-deliver.mjs` finds the plan under the clone's `Plan directory`, flips `State:` there and pushes to the clone's default branch (or its `State branch`). The `Deliver command` agent arm (`startBoardRun`, `tree: opts.repoRoot`) takes the same root.
2. **The receipt.** `recordActionReceipt(opts.repoRoot, 'deliver', slug)` writes `.plot/state/action-receipts/deliver` under the code repository. `plot-state-gate.sh` runs in the clone and reads the clone's directory, so the `State:` write there is refused as hand-edited unless the receipt is written under the clone's root. The `State:` line must carry the deliver script's own receipt in the clone. This is the plan's first `tests:` clause.
3. **The holds.** `holdFromRejection`, `holdFromClaimOnly` and `holdFromRestriction` (`rules/auto-deliver.ts:443-526`) read the candidate's plan through the plan store `registryd-main.ts` builds for auto-deliver (near `:1881`). For a source plan that store must be the clone's `planningClone.plans(ref)`, or the `Rejected:` record is read from a repository that has no such file and the hold answers `unknown` for every source plan.
4. **The chain after the delivery.** `reap` and `releaseRefs` run `plot-reap.sh --yes --plan-slug <slug>` and `plot-release-refs.sh --yes <slug>`. Desks and branch refs live in the code repository, so they stay rooted there. Both resolve the plan by slug in the code repository's `Plan directory` and die with `no plan found for '<slug>'` for a source plan. Settle this by reading `reap.ts` and `plot-release-refs.sh`, and decide in the domain which root each link takes. Never let the chain skip silently: a source plan whose desks and refs are never cleared is the estate growth `auto-deliver.ts`'s header measures (a 90 s scan that could not walk 54 worktrees).

Observable result: a source plan whose every slice native to this repository merged, and whose slices in other repositories merged too, is delivered in the planning clone by `plot-deliver.mjs` with its receipt, and the clone's plan file reads `Delivered`. A source plan with a slice in a third repository still open is not delivered. Without the key, every step behaves as today.

### The decisions the plan settles — do not re-derive them

**Delivery stays a planning-repository action.** The `State:` write happens in the clone, by the clone's `plot-deliver.mjs`, through the clone's state gate. Do not write a `State:` line from the code repository, and do not add a second delivery mechanism. A fleet in the planning repository was rejected in slice 1 because it moves six steps across the repository boundary.

**The merge decision is the pulse's, and it is already correct for a third repository.** `allSlicesConfirmed` (`isDeliverable`) reads a foreign slice as `merged` only when the pull request its `owner/repo#N` reference names merged (PR #3765), and `unknown` otherwise. A slice in a third repository that is open therefore keeps the plan out of `planAutoDeliver`. Do not re-derive this in the fleet. Test it with a fixture, and catch the naive path: a delivery that counts only the slices native to this repository would deliver a plan whose third-repository slice is still open.

**Native slices read `merged` through the long reference slice 2 writes.** A slice line in the clone carries `→ owner/repo#N` for the code repository, and `plot-deliver.mjs` in the clone reads it as a foreign pull request on the code repository's host. A short `→ #N` there names a planning-repository pull request and would never read as merged. If the delivery script in the clone refuses `branches-unmerged` for a native slice that merged, the defect is in how it reads the long reference, not in the plan.

**The host answers, not git.** `plot-pr-merged.sh` reads `mergedAt`, never ancestry. Do not decide a source plan's delivery from the code repository's `origin/main` ancestry (`## One Answer To "Did This Land"`).

**An unreadable clone delivers nothing.** Slice 1's verdict `unknown` (`rules/planning-clone.ts`) means *not known*, never *own repository*. Where the reader answers `unknown`, `planAutoDeliver` names no source plan and the fleet never falls back to running the delivery in the code repository. A hold or a failed delivery names the planning repository by `owner/repo` (`planningCloneSentence`), not the code repository. Choosing the root is a domain decision over the reader's answer (`rules/record-home.ts` is slice 2's precedent); the fleet file holds no `if` of its own.

**The failure bookkeeping is unchanged.** `retryVerdict`, `AUTO_DELIVER_MAX_FAILURES` and the in-flight marks key on the slug and live in the code repository's `.plot/state/`. Keep them there. A refused push to the clone counts as a failed delivery and retries after `retryDelayMs`; it does not release a claim.

**Rules carried over from related work.** Absent is not false: a plan missing from the clone is a refusal, not "no plan". Read the exit code, not the emptiness of stdout. A delivery is idempotent: a second run on a delivered plan refuses by name and writes nothing. No key declared: the delivery is byte-identical to today's on the same fixture.

**Layering and style.** A controller calls the domain, and only an adapter spawns. The root a delivery runs in is a domain decision; `runAutoDeliver` takes it as an argument and passes it to the `Scripts` port. Add no `spawn` or `execFile` outside `adapters/`: the CI ratchet counts them (`allowed=28`). New functions are arrows; do not rewrite their neighbours. No `quatico/...` name appears in code, tests or docs outside plain fixtures.

### Done when

The slice's `tests:` line in the plan is the specification:

- A plan with every native slice merged is delivered in the planning clone with the deliver script's state receipt.
- A plan with a slice in a third repository still open is not delivered.

Assertions a naive implementation would pass without:

- **The state gate in the clone.** The test runs `plot-state-gate.sh` against the clone after the delivery and asserts the `State:` change passes. Catches a receipt written under the code repository: the delivery appears to work in a stubbed run and the real gate refuses it.
- **No `State:` change in the code repository.** `git status --porcelain` and `git log` of the code repository read the same before and after. Catches a delivery run at `opts.repoRoot`.
- **A source plan the code repository's own `docs/plans/` also names.** With the key set, the delivery goes to the clone only. Catches a writer that finds the local plan first.
- **A clone with a `State branch`.** The `State:` write lands on that branch and not on the clone's default branch.
- **A clone whose `origin/<default>` moved.** The push is rejected and the delivery fails, retries after `retryDelayMs`, and never runs `git reset` on the clone's checkout. A dirty clone working tree is untouched.
- **The holds read the clone.** A source plan carrying a `Rejected:` record is held (`rejected`), and a source plan with no such record is not held as `unknown`. Catches a hold that reads the code repository's plan store.
- **An `unknown` clone.** `planAutoDeliver` names no source plan, and no script starts.
- **No key declared.** Same fixture, same calls, same roots as today.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add one changeset: description first, `bumps:` block last, `plan:` line inside the block. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. If the slice touches a `.sh` file such as `plot-release-refs.sh`, pay for growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override. Prefer the domain and a bundle route. Do not edit the generated `board-server.mjs` bundle; `scripts/check-no-bundle-diff.sh` refuses it. A new script needs a row in `skills/plot/scripts/README.md`; `scripts/check-helper-table.sh` is the gate.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line under `## Slices`. This slice's plan is in this repository, so the short form is right here.
- The `Started:` record is already booked with this brief. Do not write a second one.

### Scope guard

This branch owns: `runAutoDeliver`, `reap`, `releaseRefs` and `maybeAutoDeliver` in `packages/fleet/src/shared/auto-deliver.ts`, the plan store auto-deliver reads its holds from in `registryd-main.ts`, the receipt call, the domain rule that picks the delivery's root, and their tests. It does not touch: the record writers of slice 2 (`brief-book.ts`, `record-pr.ts`, `record-repo.ts`, `rules/record-home.ts`) beyond calling them, the plan-read side of slice 1, board cards (Board slice), or `skills/plot/SKILL.md` prose (Docs slice).

Other branches in flight in sprint `plot-builds-axsy`:

- `feature/the-board-shows-plans-from-the-planning-repository` (this plan, waits on slice 1 only): board plan cards. It may run beside this branch. No shared file expected.
- `bug/auto-deliver-refuses-a-restricted-default-branch` (plan `plot-runs-in-a-bitbucket-code-repository`) merged as #3832 and changed `holdFromRestriction` in this same file area. Read it first and rebase onto `main` before opening the PR.
- `bug/board-free-desks-unknown` and `bug/the-bitbucket-api-budget-reads-an-estimate` (plan `a-free-agent-reads-as-free-on-the-snapshot`): board snapshot and budget reading. `registryd-main.ts` is large and shared, so expect nearby hunks.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
