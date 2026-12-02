## Implementation brief — plot-runs-in-a-bitbucket-code-repository (slice: Delivery)

- **Plan (canonical):** `docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `bug/auto-deliver-refuses-a-restricted-default-branch` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice `docs/adoption-guide-bitbucket-code-repository` waits on this slice and on `bug/bitbucket-checks-read-build-statuses` (PR #3821). The guide documents what this slice builds, so keep the log line and the refusal wording stable once merged.

### What to build

Two defects, one slice (issue #3731). On Plot 2.36.1 fleetd auto-delivered to a protected default branch with no `State branch` key. The push was refused five times, and the local branch `plot/deliver-<slug>` stayed behind each time.

1. **A hold.** Before `runAutoDeliverPass` (`packages/fleet/src/shared/auto-deliver.ts`) starts a delivery, it asks `Host.branchRestrictions(<default branch>)` (`packages/domain/src/ports/host.ts:626`). Where the answer holds a push-or-merge restriction and `State branch` is absent or empty, the pass starts nothing and logs one line that names the key. The hold sits beside the two that exist (`holdFromRejection`, `holdFromClaimOnly`, `packages/domain/src/rules/auto-deliver.ts`): no in-flight mark, no failure record, no count toward `AUTO_DELIVER_MAX_FAILURES`. Extend `AutoDeliverHold` with a third reason, and keep the decision a domain rule that takes the readings as values (`restrictions`, `stateBranchKey`), as `holdFromRejection` takes `reading`. The fleet reads the key with `readConfig(opts, 'State branch', '')` (`packages/fleet/src/shared/config-reader.ts:41`) and the restrictions through `hostOf(opts)`.
2. **A cleanup.** `runDeliver` in `packages/board/src/server/entry/deliver.ts` (the `'rejected' in pushResult` branch) removes the booking worktree and keeps the branch `plot/deliver-<slug>`, and its warning says "Land '<bookbr>' by hand". Every other failure path in that function calls `cleanup()`, which is `ctx.trees.removeWithBranch(tmpwt, bookbr)`. Make the rejected-push path call `cleanup()` too, and change the warning: the branch no longer exists, and the delivery is idempotent, so the sentence says to re-run the command once the push works.

### Settled decisions — do not re-derive them

- **Refuse; open no records pull request.** `[question-deliver-refusal]` is open in the plan and its recommendation is the one built here: refuse and name `State branch`. A records pull request is a second write path for the delivery, and `State branch` already is the sanctioned route (`plot-state-sync.mjs --pr`, which `runDeliver` already calls). Do not add a PR fallback.
- **One predicate for "restricted".** `proposeStateBranch` (`packages/domain/src/rules/state-branch.ts`) decides which restriction words count through the private `restrictsPushOrMerge` (`protected`, `push`, `restrict_merges`, `enforce_merge_checks`, `require_*`). Export that predicate and use it; do not write a second, narrower list. Two lists would disagree about the same branch, and adoption would propose `State branch` for a repository this hold lets through, or the reverse.
- **An unaskable reading does not hold.** Adoption reads `unverified` on a 403, a missing adapter or an empty answer, and never reads it as unrestricted. Here the opposite error is the expensive one: a token that cannot read protection (a 403 on GitHub for a non-admin token) would stop auto-deliver for every repository it serves. A refused push is already bounded by `AUTO_DELIVER_MAX_FAILURES` and `retryVerdict`. So an `unaskable` answer starts the delivery as today. Test it, because it is the line a hold written as "every unknown holds" crosses. If you disagree, report it; do not change it silently. The previous slice's "every `unknown` holds" (`holdFromRejection`) is about a plan file read, where a wrong answer re-delivers a rejected plan, and does not carry over.
- **Ask once per pass, and only when a plan is about to start.** The host budget is the scarce resource: the measured tick on `quatico/axsy-integrationlayer` spent 1112 requests an hour against bb's 800. Ask after the other holds settled and only if at least one candidate remains. The answer is per repository, so one call serves every candidate. A memo across passes is allowed, bounded in age (the key and the restriction can both change by a person's hand); it never outlives a change of the `State branch` value.
- **A declared key skips the host.** `State branch` set means the delivery targets that ref (`writeTarget`, `packages/domain/src/rules/write-target.ts`), so the default branch's restrictions are irrelevant and the host is not asked. This is `proposeStateBranch`'s own rule ("a key already set is the operator's decision").
- **Out of scope:** the board's Deliver control and `/plot-deliver` run by hand (a person sees the push refusal and decides); the Checks reading (#3732); the adoption guide; any change to `allSlicesMerged`, the scan or `planAutoDeliver`.
- **Carried invariants.** Absent is not false. Read the exit code, never the emptiness. A hold is a skip, structurally outside the marks and failures bookkeeping: build it so five held passes leave no mark and no failure for the slug.

### Done when

The plan's slice tests are the specification: *a restricted default branch with no State branch starts no delivery and logs the key; a refused push leaves no worktree and no plot/deliver branch.* Lift the assertions a naive implementation passes without:

- **Five held passes** leave no in-flight mark, no failure record and no "failed … consecutive deliveries" line. A hold built as a failure passes every other test and stops the plan after three passes.
- **The log line** names `State branch` and the plan, and appears once per slug across passes (`heldLogged`), not once per tick.
- **A declared `State branch`** with a restricted default branch delivers, and the fake host records zero `branchRestrictions` calls.
- **An unrestricted default branch** (`[]`) delivers as today.
- **An unaskable answer** delivers as today.
- **One host call per pass** for two candidates, and zero where every candidate is held by the earlier holds.
- **The refused push** leaves neither the worktree under `Worktree root` nor the local branch `plot/deliver-<slug>` (assert `git branch --list` and `git worktree list`, not the return code), and its warning no longer says "Land … by hand".
- **The corpus.** `packages/domain/corpus/deliverable.corpus.test.ts:20-35` lists the exclusions from the deliverability comparison; add one line naming this hold. No corpus pair arises.

Plus: a changeset for `plot` (`patch`), description first and the `bumps:` block last, then `./scripts/check-changeset-packages.sh`. New domain code and new fleet helpers are arrow functions, with factual TSDoc and no decision history. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. The slice adds no shell. If you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses growth, so remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. Append `→ #<number>` to this branch's line in the plan's `## Slices` section when the PR exists. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/auto-deliver.ts`, the export in `packages/domain/src/rules/state-branch.ts`, `packages/fleet/src/shared/auto-deliver.ts`, the caller wiring in `packages/fleet/src/shared/auto-writes.ts` only if the memo needs it, the rejected-push path in `packages/board/src/server/entry/deliver.ts`, their tests, the corpus exclusion comment and the changeset.

In flight beside it: `bug/bitbucket-checks-read-build-statuses` (PR #3821) owns the Bitbucket build-status reading in `plot-host.sh` and the host adapters' `pr-list` and `pr-state`; do not touch them. Plan `a-fleet-implements-a-plan-from-a-planning-repository` owns the planning-repository path; this plan does not wait on it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
