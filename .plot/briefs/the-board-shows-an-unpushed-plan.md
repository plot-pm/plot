## Implementation brief — one-person-one-agent-path (slice: Unpushed plan card)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-board-shows-an-unpushed-plan` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice has no `waits:` marker and sits second in `## Slices`; the slice above it (`bug/the-stack-rule-names-the-node-floor`, #4319) is open. The slice order is the plan's rule, so confirm with `plot-host.sh pr-merged bug/the-stack-rule-names-the-node-floor` before you claim the branch. The two slices share no file.

### What to build

A first-time adopter runs `/plot-idea`, which creates the plan on a local `idea/<slug>` branch. The board then shows no card for it until the branch is pushed (#4289). Step 5 of the 30-minute path ("the board shows the plan") fails on that first plan.

The cause: both readers of branch plans list only `refs/remotes/origin/<prefix>*`.

- The board's card path: `prefixedBranches` (`packages/board/src/server/board.ts:1009`, the `branchTips` call at line 1035) feeds `collectBranchPlans` (line 1198) and `readBranchPlans` (line 1117). Both read the tree and the blob at `origin/<branch>`.
- The domain's `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts:79`) uses `refs/remotes/origin/${p}/*` and `origin/${tip.branch}` the same way.

Make the cards read local branches under the configured prefixes as well, through `refs.branchTips(['refs/heads/<prefix>*'])`. `readBranchReadings` already does a local read (`plan-walk-branches.ts:352`, `refs/heads/`) and treats a failed local read as no local heads. Do the same here. Mark the card as local (a property on the plan's record in the domain, so a unit test asserts it and no component decides it).

The tree and blob reads take a ref. For a local-only branch the ref is `refs/heads/<branch>` (or its tip sha), not `origin/<branch>`. Take the tip sha from the listing: `tipOf` and the cache key already carry it.

Where a branch exists both locally and on the remote, it yields one card. Read the remote tip when the two are equal. When the local branch is ahead, read the local one, since that is where the person's plan is. Name the rule in the domain, once.

The plan is canonical: read `## Slices › Unpushed plan card` and the panel amendment that scopes #4289.

### Settled decisions — do not re-derive

- **The change is for the board's cards only.** Plan amendment: "#4289 stays scoped to the board's cards; the shared origin-ref readers (`board-card-reads.ts:86`, `plan-walk-estate.ts:88`) and the delivery check keep reading origin refs." The alternative, widening `readBranchPlans` and `plan-walk-estate` to local refs, was rejected because the delivery check would then read a branch nobody pushed as work that exists on the remote. Done-when says `plan-walk-estate` and the delivery check "answer as before", so a test pins that.
- **Where the card path and `board-card-reads.ts` meet, add the local read at the card's caller, not inside the shared function.** If the only way to share code is to touch `readBranchPlans` in `board-card-reads.ts`, give it an explicit input (a list of local tips) that defaults to none, so `plan-walk-estate` and fleet callers read exactly what they read today.
- **A merged branch shows no card, and the rule is the existing one.** A local idea branch whose remote was deleted after its PR merged carries a plan file that `origin/<default>` now holds. `branchPlanSet` drops every path the default branch carries (`onDefault`), and `refs.contains` skips a branch the default branch contains. Squash-merge rewrites commits, so containment says `no` for that branch. The `onDefault` path filter is therefore what hides it, not ancestry; do not add an ancestry decision (`scripts/check-ancestry-decisions.sh`, and the "One Answer To Did This Land" rule: ancestry only skips work here, declared as `plot-ancestry: prefilter`).
- **Read failures stay quiet.** An unreadable local listing adds no card, the same as the origin listing (`prefixedBranches` comment: "An unreadable listing is no branches"). Absent is not false: do not turn a failed read into an empty plan set that clears a cached card.
- **The cache key must cover the local tips.** `branchPlanCache` (`board.ts:1198`) keys on branch names and tips. A local plan branch that moves (a commit adds the plan) while no remote moves must invalidate it. `estateInputsKey` (`board.ts:3560`) also names the tips; give both the same listing. Without this, the card appears only after a restart, and the fails-first test passes on a cold cache only.
- **Prefix spelling differs between the two readers.** `Branch prefixes` reads as `idea/, feature/`, and `board.ts` builds `refs/remotes/origin/${p}*` from `p = "idea/"`; the domain reader takes prefixes without the trailing slash and builds `${p}/*`. Build the local pattern the way the reader you touch builds its remote one.
- **A local branch named like a remote one is not renamed.** `refs-git.ts:977-987` strips `origin/` from `refname:short`, so a local `idea/x` and a remote `idea/x` produce the same branch name. De-duplicate by name before the tree reads, not after, or the plan reads twice.

### Done when

The plan's tests line for this slice is the specification. Each case below is a test that fails first:

- A plan only on a local idea branch yields a Draft card. This catches an implementation that still lists only `refs/remotes/origin/`.
- A local branch equal to its remote yields one card, not two. This catches a union with no de-duplication.
- A local branch ahead of its remote yields one card, read from the local tip. This catches reading the remote copy of the plan, which lacks the local commit.
- A local idea branch whose remote was deleted after its PR merged (plan file now on the default branch) yields no card. This catches a rule that shows every local branch.
- `plan-walk-estate` and the delivery check answer as before: pin their existing outputs against a repository with a local-only plan branch. This catches a change that leaked into the shared readers.
- A local plan branch that gains a commit while every remote tip stays the same changes the cache key. This catches a stale `branchPlanCache`.
- The card is marked local, and the marker is a property asserted without rendering.

Plus: a changeset (`'@plot-pm/board': patch` or `'plot': patch`, whichever package the change lands in; description first, `bumps:` block last; `./scripts/check-changeset-packages.sh`). The plan's one `'plot': minor` changeset belongs to the README slice, so do not write that one here. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. Generated bundles stay out of the diff (`scripts/check-no-bundle-diff.sh`). The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply. A function you write is an arrow, and a new TSDoc block states what the export does and how it fails, with no history.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. It records `→ #<number>` on this branch's line in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

Owned by this branch: the board's card path in `packages/board/src/server/board.ts` (`prefixedBranches`, `collectBranchPlans`, `readBranchPlans`, `estateInputsKey`), the domain property that marks a card local (`packages/domain/src/entities/` and `rules/plan-card-facts.ts` if the marker is shown), and their tests. Touch `packages/domain/src/workflows/board-card-reads.ts` only to add an optional input as above.

In flight elsewhere: `bug/the-stack-rule-names-the-node-floor` (#4319) edits `packages/domain/src/rules/stack.ts` and `skills/plot-board-setup/SKILL.md`; no overlap. Later slices of this plan edit `skills/plot-approve/SKILL.md`, `skills/plot-init/SKILL.md`, the README and `docs/`; none edit the files above. `bug/plan-state-leaves-no-hand-step` and `feature/the-board-orders-plans-by-age` come after this one and may touch `board.ts`; they wait on nothing here, so rebase on `main` before each push.

If you find something the plan did not anticipate, report it rather than improvising outside scope. One such risk is known and not decided here: a local branch whose PR was closed unmerged and whose remote was deleted still shows a card, since only the default branch's contents hide a card. Report it in the PR rather than adding a rule.
