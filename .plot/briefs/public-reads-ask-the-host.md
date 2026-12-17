## Implementation brief — public-plot-narrows-to-planning (slice: Public lifecycle asks the host)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `infra/public-reads-ask-the-host` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice order: this slice follows `feature/board-loads-a-tab-extension` (#4264), `infra/planning-core-removal-gate` (#4268), `infra/the-hook-splits-its-gates` (#4269), `infra/the-lifecycle-rules-stand-alone` (#4271) and `infra/the-board-stands-without-the-fleet-package` (#4273), all on `main`. `feature/the-board-shows-a-release-view` waits on it, because release approval merges through the hand merge this slice writes. Nothing removes a file here.

### What to build

Today a public release merge and the two shell consumers of delivery and reconcile depend on parts that leave: `releaseApproveAt` (`packages/domain/src/workflows/release-approve.ts` and `workflows/merge.ts:70`) merges through `mergeAt`, which reads `settled`, the default-branch file, a stack verdict and the repair and hold records; `plot-impl-status.sh:122` and `plot-reconcile-scan.sh:746` read the PR index through `board/plot-pr-index-lookup.mjs`; `plot-host.sh:3382` sources `plot-budget.sh` and calls `plot-jenkins-pr-checks.mjs` on 8 lines; and the host and tracker adapters take budget, slot, ledger and Jenkins inputs. Measured on `origin/main` (`680de38b0`), `./scripts/check-planning-core.sh` reports 122 references from `packages/domain/src/adapters` and 13 from `skills/plot/scripts` into the set. This slice takes the adapter number to zero and the script number to what only the runtime and gate slices still own (`plot-desk-dirt.sh`, `plot-given-up.mjs`, `plot-review-bypass.mjs`, `plot-reap.sh`, `plot-dispatch.sh`, `plot-brief-name-gate.sh` stay for their own slices).

Four pieces, all in the plan's `builds:` line:

1. **`workflows/hand-merge.ts`**, a new workflow per `[decision-hand-merge]`. At merge time it asks the host for the PR's head and PR checks and for the default branch head's checks, then merges pinned to `<sha>`. It refuses `head-moved`, `release-pr` (a `changeset-release/` PR), `person-hold` (through `prPersonHold`, which stays public), `checks-failing`, `default-branch-red`, `review-not-passed` (only where `Review app` is configured and the head has no passing `plot/review`) and `unaskable` wherever the host gives no answer to one of those questions. It reads no `.plot/state/default-branch.json`, no `settled` reading and no stack verdict.
2. **`release-approve.ts` and `entry/merge.ts` on it.** `releaseApproveAt` merges through `handMergeAt` instead of `mergeAt`. `entry/merge.ts` (the `plot-ask.mjs merge` entry) exports the hand merge. `workflows/merge.ts` stays untouched for the parts that move out; `infra/remove-the-autonomous-rules` deletes it.
3. **`review-missing` only where `Review app` is configured** (`[decision-review-check]`), in `releaseApprove` and in the hand merge alike.
4. **Host-direct reads.** `plot-impl-status.sh`, `plot-reconcile-scan.sh`, `release-approvable.ts`, `release-prepare.ts`, `release-plan-rows.ts`, `unrecorded-slice-prs.ts`, `pr-maps.ts` and `controllers/deliverability.ts` read PRs from the host. The Discovery tab reads issues from the tracker, and `plot-host.sh` stops sourcing `plot-budget.sh` and calling `plot-jenkins-pr-checks.mjs`. The 20 adapter seam files listed in the plan under `### Seam files › Domain adapters` lose their budget, slot, ledger and Jenkins inputs, and the four replay fixtures (`bitbucket-replay.ts`, `github-replay.ts`, `bounded-run-group-standin.ts`, `corpus/jenkins-listing-replay.ts`) follow.

The plan is canonical; this is orientation. Read `[decision-hand-merge]`, `[decision-review-check]` and `[decision-host-direct]` before the code.

### Decisions the plan settles — do not re-derive them

- **A new workflow, not an edited `mergeAt`.** `mergeAt` is 943 lines of `stack-verdict`, `settled`, default-branch reading and repair admission, all of which leave. Editing it keeps a removal slice entangled with the public merge; a 3.x `default-branch.json` left on a machine must change no public answer, and a test says so.
- **No answer is a refusal, because a merge cannot be undone.** The panel disagreed on this and the plan decided it (`[question-hand-merge-holds]`). `unaskable` wherever the host answers no PR checks or no default-branch head checks. Do not weaken it to "proceed with a warning".
- **The host pins on its own and the hand merge pins on its own.** Bitbucket's merge endpoint takes no head precondition, so the hand merge re-reads the head immediately before merging and refuses `head-moved` on a mismatch, the refusal name GitHub uses. `canPinMerge` and `hostPinsMerges` in `merge.ts` show the existing shape; write the hand merge's own, do not import `merge.ts`.
- **A passing `plot/review` is required only where `Review app` is configured**, in both places. With a check in only one, every public release refuses. A repository ruleset may still require the status, and then the host refuses whatever Plot admits; this repository's ruleset does, so no removal slice merges unless a reviewer still writes `plot/review` (`[decision-removal-waits]`).
- **No index, budget or backoff on the public path.** `impl-status-index.test.ts` and `scan-index.test.ts` invert: with a store present, the host is asked. The index never said `pr: 'none'`, and the host-direct read does not either: an empty or failed answer reads `unknown`, never *no PR* (measured 2026-08-27: an empty result read as *no PRs* refused four fully merged plans). The accepted regression is no rate-limit protection for a single operator.
- **Delivery reads the host's `mergedAt`, never ancestry and never a PR's `state`** (CLAUDE.md, One Answer To Did This Land). `deliverability.ts` keeps that when it drops `pr-index`, `claim-only-slice` and `merged-row`.
- **`plot-host.sh` stays the one place that talks to the host CLI** (`scripts/check-host-cli-callers.sh`). Do not move a `gh` or `bb` call into a consumer.
- **Kept although the glob matches:** `rules/listing-page.ts`, `entities/limit.ts`, `board/plot-listing-walk.mjs`, `board/plot-listing-pages.mjs` and `rules/checked-review.ts`. The ports' `limit()` type stays; the adapters stop recording into a budget, and a Host's `limit()` answers what the host says rather than what a ledger holds.
- **Function style.** Every function you write or rewrite in `packages/domain` is an arrow (`export const f = (…) => …`). Do not convert a neighbour you only pass through. TSDoc states what an export does, its parameters, its return and its failure; the reasoning goes in the commit message.

### Done when

The plan's slice tests are the specification:

1. `packages/domain/test/hand-merge.test.ts`, run once over a GitHub and once over a Bitbucket host fixture: merges pinned to the asked head; refuses `head-moved`, `release-pr`, `person-hold`, `checks-failing`, `default-branch-red`, and `unaskable` where the host answers no PR checks or no default-branch head checks. Merges with no `plot/review` status where no `Review app` is configured and refuses `review-not-passed` where one is. A 3.x `default-branch.json` on disk changes no answer.
2. `releaseApprove` with no `Review app` configured and no `plot/review` status proceeds past `review-missing` and merges through `hand-merge`.
3. `test/reconcile/impl-status-index.test.ts` and `scan-index.test.ts` invert: with a store present, the host is asked. Fails before: zero host calls.
4. `check-planning-core.sh` over `packages/domain/src/adapters` and `skills/plot/scripts` reports zero kept-to-set references from this slice's files.

Add the assertions a naive implementation would pass without:

- **A refusal fixture per host answer shape: failed, empty and absent.** A hand merge that treats an empty checks list as green passes the four listed refusals and merges a PR whose checks the host never reported. It catches `unaskable` collapsing into `checks-failing`.
- **A moved head between the read and the merge, on Bitbucket.** It catches a hand merge that pins only where the host has a precondition.
- **A fixture with `Review app` configured and a `plot/review` written by another login.** `checked-review` already refuses a foreign writer; the hand merge must keep it, or a release refuses and a hand merge does not.
- **A store present with a `MERGED` row for a branch the host holds open.** It catches a consumer that reads the index "just in case".
- **A grep-free check that `plot-host.sh` still answers `pr-state` for Jenkins-backed fixtures with no `plot-jenkins-pr-checks.mjs` present.** A removal of the call that also removes the answer passes the type check.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice carries no changeset (`[decision-major]`). `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: this slice edits `plot-host.sh`, `plot-impl-status.sh` and `plot-reconcile-scan.sh`, so it must remove more shell than it adds (the index and budget reads leave, which pays for it). The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. It stores no number and has no override. The PR carries no generated bundle (`scripts/check-no-bundle-diff.sh`); `main` builds its own. Each `scripts/check-*.sh` the local-checks command prints must pass, `check-planning-core.sh` included.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Where `## Plot Config` names a project board, the opener sets the PR to Ready.

### Scope guard

This branch owns `packages/domain/src/workflows/hand-merge.ts` and `release-approve.ts`, `packages/board/src/server/entry/merge.ts`, `packages/domain/src/adapters/host/`, `adapters/tracker/`, `adapters/refs/refs-git`, `adapters/sprint-scope-ref`, `adapters/trees/`, `adapters/process-probe/process-probe-system`, `adapters/index.ts`, the five release and PR rules named above, `controllers/deliverability.ts`, `plot-host.sh`, `plot-impl-status.sh`, `plot-reconcile-scan.sh`, the four replay fixtures, and the tests of those files. It does not own:

- `workflows/merge.ts` and its callers' removal (`infra/remove-the-autonomous-rules`), nor the lines of `plot-reconcile-scan.sh` that load `plot-desk-dirt.sh`, `plot-given-up.mjs`, `plot-review-bypass.mjs` and `plot-reap.sh` (`infra/remove-the-agent-runtime`).
- `plot-install-hooks.sh` and `plot-state-receipt.sh` (gate split, runtime).
- The Release view in the Planning tab (`feature/the-board-shows-a-release-view`).

Slices in flight: none claimed at dispatch (`git ls-remote origin infra/public-reads-ask-the-host` answered no ref on 2026-12-16). If you find something the plan did not anticipate, report it rather than improvising outside scope.
