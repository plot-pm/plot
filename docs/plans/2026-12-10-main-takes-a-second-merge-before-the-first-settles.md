# Main takes a second merge before the first settles

> A merge into `main` waits for the merge before it to settle, because the merge commit changes code and its own `validate` takes 16 minutes or more; bookkeeping and bundle commits after it never hold a merge, so one PR merges per run. A merge lands onto at most one unsettled PR merge when its paths are disjoint from it and the merge-tree is clean, which is the deferred fourth slice of an earlier plan.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #4128
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-10, jwloka, plan-PR #4132 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/main-takes-a-second-merge-before-the-first-settles`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- fleetd's merge arm, `mergeAt` and `plot-ask.mjs merge` admit a PR onto a default-branch tip that carries at most 1 unsettled code commit, when the PR's changed paths are disjoint from that commit's paths and `git merge-tree` of the tip with the PR head is clean. Merges stop waiting a full `validate` per PR.
- New refusals `stack-full` and `paths-overlap`. `default-branch-red`, `default-branch-stale`, the repair admission and the settled-past rule for bookkeeping commits keep their behaviour.
- `ci.yml` keeps `cancel-in-progress: false` for a push to `main`.

<!-- Board impact: the board renders merge refusals by name, and `stack-full` and `paths-overlap` are two new names it renders. No change to the plan format, the plan template, the helper scripts or the `docs/plans` layout. -->

## Motivation

Issue #4128 reports that commits after a merge keep `main` unsettled, so merges run at about one per 15 to 20 minutes, and asks why the rule that passes bookkeeping commits above a green `settled` commit does not apply. The issue's premise does not hold. The runs of 2026-12-10, read from the Actions API and `origin/main` at `ab7149cd8`, show a different cause.

**The bookkeeping pass applies, and it did on 2026-12-10.** `settledPast` (`packages/domain/src/rules/settled-past.ts:43`) accepts a line of up to 50 commits whose every first-parent diff lies in `plotPathSetOf` (`packages/fleet/src/shared/auto-merge.ts:370`): the plan, active, delivered, sprint and release directories, `.plot/briefs/`, the hold file and the bundles `packages/board/build.mjs` declares. The commits after #4117's merge are in that set: `5f3769b` (`plot: build the board artifact`) changes `skills/plot/scripts/board/plot-fleetd.mjs` and `plot-scan-walk.mjs`, and `e24a682` changes `.plot/briefs/` and `docs/plans/`. Neither moves the hold.

**The merge commit itself holds the next merge.** #4117 merged at 20:00:41Z as `b4bf616`, which changes `packages/domain/src/rules/known-pr.ts`, `packages/fleet/src/server/entry/registryd-main.ts` and 8 more code and test files. That commit lies outside the path set, so `settledPast` answers false until a later commit settles: `slicePrNext` holds `merge-in-flight` (`packages/domain/src/rules/slice-pr-next.ts:694`) and `mergeAt` refuses `default-branch-unsettled` (`packages/domain/src/workflows/merge.ts:468`). The settled commit was `ab7149c`, green by its `validate` at 19:50:01Z. `b4bf616`'s own run started at 20:00:44Z and was still in progress at 20:12:43Z, so #4121 (green and reviewed since 17:45Z) waited behind it.

**One merge per `validate` is the bound, and the measured `validate` takes 16 minutes or more.** The run on `ab7149c` selected at 19:34:02Z and reported `validate` at 19:50:01Z, 16.0 minutes later, after it queued 12 minutes in `main-push` behind a running run. Four code PRs merged between 18:18Z and 20:00Z: #4120 at 18:18:19Z, #4097 at 18:50:27Z, #4118 at 19:15:57Z, #4117 at 20:00:41Z, gaps of 32, 25 and 45 minutes, 2.4 per hour. The plan [`main-merges-more-than-one-pr-per-ci-run`](2026-11-17-main-merges-more-than-one-pr-per-ci-run.md) set the target at 3 per hour and deferred its slice 4 (`feature/merges-stack-two-deep`) until a measure after its slice 2 stayed under 3. The 2026-12-10 window is that measure.

**A newer push cancels a pending run and delays the verdict, and it cancels no work.** #4097 merged as `3c113c5` at 18:50:27Z while `efa405e`'s run was in progress. `3c113c5`'s run was pending, `56b112a` (the bundle commit) replaced it at 18:51Z, and `c64fe5a` replaced that at 18:52Z. The run on `c64fe5a` tested the merge, started after `efa405e`'s run ended at 18:54Z and ran to 19:17Z. The newest run always tests every commit below it, so no verdict is lost, but the verdict for #4097 arrived 27 minutes after its merge instead of 16. `cancel-in-progress: true` does not fix this: the comment at `.github/workflows/ci.yml:70-78` records a median push gap of 1.9 minutes against a full run of at least 19.9 minutes, so a head would conclude almost never. On 2026-12-10 `origin/main` took 38 push runs between 17:34Z and 20:03Z, 30 of them cancelled.

**The earlier plan's design stays the answer.** Its step 4 (`docs/plans/2026-11-17-main-merges-more-than-one-pr-per-ci-run.md:76-97`) admits a PR onto a tip with at most 1 unsettled code commit, requires disjoint paths and a clean merge-tree so that the revert of the lower PR applies over the upper one, and relies on its slice 3 (#3521, `redMainPicker` names the oldest red candidate) to name the culprit. `stackVerdict`, `stack-full` and `paths-overlap` do not exist on `origin/main` (`git grep` over `packages`, `skills` and `docs` finds them only in that plan).

## Design

### Approach

- **`[decision-lift-the-deferral]` This plan builds the deferred slice 4 and does not edit the earlier plan.** The earlier plan is Released and its deferral condition is met by the measure above. This plan carries the build, the tests and the CLAUDE.md amendment under its own slice, and cites the earlier plan's step 4 as the design.
- **`[decision-stack-verdict]` One pure rule decides the stack.** `stackVerdict(unsettled, prPaths, mergeTree, pathSet)` in `packages/domain/src/rules/stack-verdict.ts` takes readings as values and answers `settled` (every unsettled commit is in the path set, today's `settledPast` answer), `admit`, `stack-full`, `paths-overlap` naming the shared paths and the commit, or `merge-in-flight` where the line, the PR's paths or the merge-tree is unread. A commit counts toward the depth when its first-parent diff has a path outside the path set, merge or not. Bookkeeping commits and bundle commits do not count. The depth is a domain constant, 1 counted commit before the PR, so at most 2 PR merges are unsettled after it lands. `mergeArm`, `merge()` and `mergeAt` call the rule in place of `settledPast`, so the three sites cannot disagree.
- **`[decision-bound]` The risk is a merge onto a tip whose own `validate` has not concluded, and it is bounded four ways.** (1) The reading is green, fresh and not stale: `settled.state` is `green` and `defaultBranchAgeMs` is within `Checks wait`, so no stack forms on a red, stale or unread reading. (2) At most 1 unsettled code commit lies below the PR, and the 5-commit line limit of the walk (`ANCESTOR_ASKS_MAX`) holds, so every unsettled commit was asked in the refresh that wrote the reading. (3) The PR's paths are disjoint from that commit's paths and `git merge-tree` is clean, so the revert of the lower PR applies over the upper one. (4) A red main names the oldest red candidate (`redMainPicker`), the revert arm reverts it, and `default-branch-red` holds every other merge until the next settled green. The failure that remains is two independent breaks in one stack, which ends at `exhausted` and goes to a person through `plot-ask.mjs repair-pr`. A merge that `repairMergeVerdict` admits on a red main never stacks and keeps the `settled.sha === headSha` requirement.
- **`[decision-no-ci-cancel]` The CI concurrency group stays as it is.** `cancel-in-progress: true` for a push is refused by the measurement at `ci.yml:70-78`. A separate group for a bookkeeping push is not expressible, because the group is evaluated before the `select` job knows which paths changed, and #3940 (a `paths-ignore` for bookkeeping pushes) was reverted in `d77dc98b1` because the plan-shape gates must read those pushes. The test for this decision reads `ci.yml` and fails if `cancel-in-progress` for a push is not `false`.
- **`[decision-bundle-commit]` The board artifact build commit needs no change.** It already does not reset settling: its paths are in `plotPathSetOf` through `shippedPathsOf`, and `settledPast` passes it. A test over a line of one merge commit and one bundle commit asserts `admit` for a PR with disjoint paths, and `settled` where the line holds the bundle commit alone.
- **`[decision-measure]` The slice states the throughput it expects and the plan keeps the measure.** One merge per `validate` becomes up to two per `validate`: about 3.7 merges per hour at the observed 16-minute `validate`, against 2.4 measured. The proof is the unit tests; the hourly figure is read again from the host's `mergedAt` over a working day with at least 6 PRs ready.
- **`[decision-claude-md]` The slice amends the CLAUDE.md paragraph "One hold reads a non-terminal answer, and the exception is its reversibility".** It states that a merge into the default branch passes a tip whose commits past a green `settled` commit are bookkeeping-only, or include at most 1 counted code commit with disjoint paths and a clean merge-tree, and it names `stack-full` and `paths-overlap`.

### Open Questions

- [ ] `[question-depth]` Is a depth of 1 counted commit right, or does the slice first measure depth 0 with a faster `validate`? Recommendation: depth 1, as the earlier plan decided, kept as a domain constant.
- [ ] `[question-validate-time]` Does the plan also cut the 16 minutes of `validate` for a merge run, for example by skipping `corpus` or the census on a push whose PR already ran them? Recommendation: no, keep this plan to the merge rule; a shorter run is its own plan with its own measure.
- [ ] `[question-plot-ask]` Does `plot-ask.mjs merge` read the same `unsettled` line, the path set and the merge-tree as fleetd does? Recommendation: yes, through `mergeAt`, as the earlier plan states, and the slice's test asserts both callers refuse `stack-full` with the same reason.
- [ ] `[question-issue-premise]` The issue asks that a push to `main` that supersedes an older tip cancels the older run. Does the person accept `[decision-no-ci-cancel]`? Recommendation: yes, on the 1.9-minute against 19.9-minute measure.

## Slices

### A merge lands onto one unsettled merge

- `bug/main-takes-a-second-merge-before-the-first-settles` — `stackVerdict` admits a PR onto a default-branch tip with at most 1 unsettled code commit whose paths are disjoint from the PR and whose merge-tree is clean; `mergeArm`, `merge()` and `mergeAt` call it; the CLAUDE.md paragraph states it <!-- builds: stack-verdict.ts in packages/domain/src/rules, the call in slice-pr-next.ts and workflows/merge.ts, the headChanges and conflictPaths readings in packages/fleet/src/shared/auto-merge.ts, the two refusal names in the board's refusal table, the CLAUDE.md amendment --> <!-- tests: tests that fail before the change. packages/domain/test/stack-verdict.test.ts: a line of one code commit and two bookkeeping commits with a disjoint PR answers admit; a line of two code commits answers stack-full; a shared path answers paths-overlap naming the path and the commit; an unread line, an unread PR diff and an unread merge-tree answer merge-in-flight; a line of bundle and plan commits alone answers settled; a plan-only PR merge does not count (fails before: the module is missing). packages/domain/test/slice-pr-next.test.ts: a green fresh reading with one unsettled code commit and a disjoint PR answers merge, a red reading answers default-branch-red, a stale reading answers default-branch-stale, and a repair-admitted merge still requires settled.sha equal to the head (fails before: merge-in-flight). packages/domain/test/merge.test.ts: mergeAt refuses stack-full and paths-overlap with the arm's reasons and merges the disjoint case (fails before: default-branch-unsettled). test/reconcile: ci.yml keeps cancel-in-progress false for a push to main --> → #4134

## Notes

Created on 2026-12-10 from issue #4128. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The issue's two expected outcomes are answered as follows. The board artifact build commit already does not reset settling (`[decision-bundle-commit]`). The bookkeeping pass already applies, and the wait comes from the merge commit's own run (`Motivation`). A cancelled superseded push run is refused on the measurement at `ci.yml:70-78` (`[decision-no-ci-cancel]`).

The slice stays one branch. The rule, its three callers and the refusal names change together, because a caller that keeps `settledPast` would refuse what another admits.

**Docs to update:** the TSDoc of `stackVerdict`, `settledPast`, `mergeArm` and `mergeAt`; the CLAUDE.md paragraph "One hold reads a non-terminal answer, and the exception is its reversibility", which states the bookkeeping pass and must state the stack; the comment above `concurrency` in `ci.yml` is unchanged.

**Proposed MoSCoW tier:** Could.
