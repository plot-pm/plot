## Implementation brief — a-commit-named-slice-delivers-unattended (slice: Commit-named slices)

- **Plan (canonical):** docs/plans/2026-12-03-a-commit-named-slice-delivers-unattended.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/auto-deliver-reads-commit-named-slices` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review; `plot-review` app required on main)

This slice is first. `bug/an-unknown-auto-deliver-hold-says-it-retries` (`holdAdvice` wording, same file `packages/fleet/src/shared/auto-deliver.ts`) waits on it by heading order and builds on the code this slice leaves.

### What to build

fleetd's auto-deliver never delivers a plan finished by direct pushes. `holdClaimOnly` (`packages/fleet/src/shared/auto-deliver.ts:783-807`) sends every branch whose pulse state is `merged` to `carriedWorkOf` (`packages/domain/src/rules/claim-only-slice.ts:34-46`). A slice merged by a direct push has no merged PR, so `prMergeCommit` answers `''`, `carriedWorkOf` answers `'unknown'` (`:40`), `holdFromClaimOnly` holds the plan, and `'unknown'` is never cached, so the host is asked again on every pass. On Bitbucket one `pr-merge-commit` call takes about 10 s (#2781). A planning repository that names its slices by commit (`→ commit <sha>`) therefore waits for a person on every plan.

The board already answers this: `packages/board/src/server/controllers/deliverability.ts:354` reads `b.commits.length > 0 ? true : await carriedWorkOf(ports, b.branch)`. Move that ternary into one domain rule, `carriedWorkOrCommits`, next to `carriedWorkOf` in `claim-only-slice.ts`. The board and fleetd both call it. A branch that names commits answers `true` with no host call. Any other branch goes to `carriedWorkOf` unchanged.

fleetd needs the commits: the pulse branch has no `commits` field, but `readHolds` (`auto-deliver.ts:822-840`) already reads each candidate's plan through `PlanStore`, and the plan-store record carries a branch's `commits` (`packages/domain/src/adapters/plan-store/plan-store-shell.ts:103`). Have `readHolds` return, with each hold, the branches of that plan that name commits, and pass them to `holdClaimOnly`. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**One domain function, not two copies of the ternary.** The plan names `carriedWorkOrCommits`. Both callers use it. A second copy in fleet is the drift the claim-only slice (PR #2775 and its successor) moved `carriedWorkOf` into the domain to prevent.

**Named commits answer before the host, for a merged branch only.** The rule runs for branches whose pulse state is `merged`. It decides nothing about whether a slice merged. The delivery gate still reads a named commit as `unknown` where it lives in another repository.

**A subject-merged slice stays held.** A branch the pulse settles only by its merge subject (`Merge pull request #N from …`) carries no named commits, so it reaches `carriedWorkOf`, answers `'unknown'` and holds, as today. `CLAUDE.md` (*One Answer To "Did This Land"*) lets a subject settle a slice and never start a delivery; `allSlicesConfirmed` reads it as `unknown` on purpose. Delivering it unattended crosses the destructive-decision boundary. Do not add a subject exemption, and do not touch `allSlicesConfirmed` or `docs/domain/merge-subject.md`.

**Foreign commits count (`[question-foreign-commit]`, recommended yes).** `→ owner/repo@sha` counts as carrying work, the same as the board, which tests only `commits.length > 0`. Whether that foreign commit landed is the delivery gate's question, which reads it `unknown` and refuses. Auto-deliver asks only whether a merge carried work. Do not resolve the commit's repository in this slice. If the plan's open question has no recorded answer when you start, follow the recommendation and say so in the PR.

**Rejected: reading commits from the pulse.** The pulse branch has no `commits` field. Adding one widens the fleet reading for every consumer. The plan store already holds the answer and `readHolds` already reads it.

**Rejected: caching `'unknown'`.** Not part of this slice. A host error stays uncached so the next pass asks again; the retry wording belongs to the second slice.

**Carried-over rules.** Absent is not false: a branch with no `commits` entry is not a branch with no work, it goes to the host. Read the `boolean | 'unknown'` result whole; no `?? false` between the rule and `holdFromClaimOnly`. A commit-named answer is terminal; store it in `carried` like any `true` read.

### Done when

The plan's slice tests are the specification. They must fail before the fix:

- A candidate whose merged slices all name commits delivers with zero `prMergeCommit` calls. This catches an implementation that reads the commits and still asks the host.
- A plan with one commit-named slice and one PR-merged slice asks the host once, for the PR-merged branch only. This catches an all-or-nothing shortcut.
- A subject-merged slice with no commits still holds as `unknown`. This catches a rule that widens to every host-silent branch.
- The board's `deliverability` tests pass unchanged, and the board calls `carriedWorkOrCommits` (grep shows no second ternary).

Plus: add a changeset (package `plot` or `@plot-pm/board` per `./scripts/check-changeset-packages.sh`; description first, `bumps:` block last, see `CLAUDE.md` *Versioning*; the plan's Changelog first bullet is the description). Write arrow functions and a factual TSDoc block on every new export, with no decision history in comments.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice is TypeScript only and should add no shell. If a `.sh` file changes, remove shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/claim-only-slice.ts` and its unit test under `packages/domain/`
- `packages/board/src/server/controllers/deliverability.ts` — delegate the ternary at `:354` only
- `packages/fleet/src/shared/auto-deliver.ts` — `readHolds` and `holdClaimOnly` only
- `packages/fleet/test/unit/auto-deliver.test.ts`
- one new `.changeset/*.md`

`bug/an-unknown-auto-deliver-hold-says-it-retries` is the only other branch of this plan. It edits `holdAdvice` and `heldLogged` in the same fleet file and waits on this slice, so leave both functions alone. Branches of other plans in flight were not checked against these files at brief time; run the local checks and expect to rebase.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
