# Bookkeeping commits leave main settled

> A push to `main` that changes only plan, sprint, release, brief or hold files starts no CI run, and a merge into `main` passes any number of such commits above a settled-green commit, up to the 50-commit walk.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #3927
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3928 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-bookkeeping-line-settles-at-any-depth`
- **Started:** 2026-12-05, Jan Wloka, `bug/a-run-less-bookkeeping-commit-names-no-culprit`
- **Started:** 2026-12-05, Jan Wloka, `bug/a-bookkeeping-push-starts-no-main-ci`
- **Delivered:** 2026-12-06
- **Released:** 2026-12-07, v2.42.0

## Changelog

- fleetd's merge arm and `plot-ask.mjs merge` merge onto a `main` tip that trails the settled-green commit by up to 50 commits that change only Plot's bookkeeping paths or the generated bundles. The limit was 5, so a burst of 6 record commits held every merge until a CI run settled one of them.
- A push to `main` that changes only plan, sprint, release, brief or hold files starts no `CI` run, so it no longer takes `main`'s one CI slot from the run that tests a merge. The next run that tests code checks those files as part of the whole tree.
- fleetd's revert arm skips a bookkeeping commit that has no CI run, as it already skips one whose run was cancelled, and the default-branch refresh no longer warns that `Default branch checks` matched no run for such a head.

<!-- Board impact: none to the plan format, the plan template, the helper scripts or the docs/plans layout. The board renders the merge refusals and holds by name, and no name is added or removed. packages/board/test/fixtures/main-window-2026-11-24.ts holds a 6-commit line that slice 1 moves from refused to covered. -->

## Motivation

Issue #3927 reports 7 to 8 green, reviewed slice PRs waiting on 2026-12-05 while `main` merged about one PR every 25 to 30 minutes. The measurements below, from the Actions API and fleetd's run log for 15:00 to 16:20 UTC, refine the issue's account of the cause.

**Most of the wait is one full CI run per merge, and bookkeeping does not cause it.** The run that tested #3919's merge (head `5f1c6b72c`) started at 15:47:27, reported `validate` green at 16:05:33, and fleetd merged #3911 at 16:05:59. A full run took 18 to 22 minutes from start to `validate`. A PR merges only onto a `main` whose code has settled green, so one merge per full run is the bound while no stack exists. The bounded stack of [`main-merges-more-than-one-pr-per-ci-run`](2026-11-17-main-merges-more-than-one-pr-per-ci-run.md) step 4 is the lever for that bound; it was conditional and is not built. This plan does not change that bound.

**Bookkeeping costs a share of each cycle, in two places.**

- **The CI slot.** `ci.yml` puts every push to `main` in one concurrency group, `main-push`, with `cancel-in-progress: false`: one run executes and one waits, and a newer push replaces the waiting one. A records-only push with a green base runs the gates, `checks`, `corpus` and `validate`, not every suite. The run on `cbdc46316` (`plot: record PR #3924`) held the slot from 15:40:51 to 15:47:24. #3919 merged at 15:41:50, so the run that tested its merge waited 5.5 minutes behind a run that tested plan files. 3.4 of those minutes were `corpus`, which `validate` does not require.
- **The 5-commit line.** `settledPast` (`packages/domain/src/rules/settled-past.ts:48`) and `readUnsettled` (`packages/domain/src/workflows/unsettled-line.ts:27`) refuse a line of more than `ANCESTOR_ASKS_MAX` = 5 commits past the settled commit. On 2026-12-05, 8 record commits landed between 15:26:39 and 15:40:32. #3919's `plot/review` passed at 15:36:48; at 15:37:04 the line from the settled `a15db22bb` reached 6 commits, and the merge waited until the run on `cc9f18bbb` reported `validate` green at 15:38:16 and moved the settled commit.

**Three statements in the issue do not match the code or the runs.**

- *"Every push to `main` starts a full CI run (about 25 minutes)."* A push whose changes since the newest green `main` head are plan data only runs the gates only (`ci.yml` `select`, `planDataOnly`); the runs on `cc9f18bbb` and `cbdc46316` took 6.6 and 6.5 minutes.
- *"…and cancels the queued one before it."* The four runs that ended `cancelled` (`570b05090`, `256aba8b8`, `5dd76e1f7`, `82cd344a4`) ran zero jobs. Each waited in `main-push` and a newer push replaced it; the newer run tested the same commits. No test work was lost.
- *"The merge arm and `plot-ask merge` need the default-branch reading settled on the tip."* Both accept a tip that trails a settled-green commit by up to 5 commits inside the Plot path set (`settledPast`, since v2.35.0 for fleetd and v2.39.0 for a person). fleetd's arm names that hold `merge-in-flight`; `mergeAt` names it `default-branch-unsettled`.

## Design

### Approach

**Chosen: lift the 5-commit limit on a bookkeeping line, then stop running CI for a bookkeeping push.** The two parts depend on each other, so the plan builds both, in this order.

**Part 1: a bookkeeping line settles at any depth the walk reads.** `settledPast` and `readUnsettled` accept up to `ANCESTOR_WALK_DEPTH` = 50 commits, not `ANCESTOR_ASKS_MAX` = 5. The judgement is unchanged: every commit's first-parent diff (`Refs.commitFiles`, which reads `git show -m --first-parent`) must lie inside the Plot path set, and one path outside, a `..` path or an unread diff refuses.

The limit of 5 was a proxy. `settled-past.ts:34` justifies it as *"more than `ANCESTOR_ASKS_MAX` commits, which one refresh of the reading never asked about"*: a commit the walk did not ask might carry a concluded red run. For a line whose every commit changes only bookkeeping paths, that red cannot be about code. The code tree at the tip equals the code tree at the settled-green commit, because no commit in the line changes a path outside the set. A red run on such a commit is a plan-data failure or a flake. The code invariant needs only the settled-green commit and the path judgement, and both hold at any depth. The walk keeps its own limit of 5 asks per refresh and is not changed: where it does reach a red commit, the settled part turns red and `default-branch-red` holds as today.

The cost is local: `readUnsettled` makes 1 `firstParentCommits` call and at most 50 `commitFiles` calls per merge pass, and no host call. A commit's diff does not change, so the adapter keeps a per-process memo keyed by sha, and a pass re-reads only the commits it has not seen.

**Part 2: a bookkeeping push starts no `CI` run.** `ci.yml`'s `on.push` gains `paths-ignore` for the paths `syncPathSet` gives for this repository's `## Plot Config`: `docs/plans/**` (which holds `active/` and `delivered/`), `docs/sprints/**`, `docs/releases/**`, `.plot/briefs/**` and `.plot/hold`. GitHub skips the workflow when every path a push changes matches. Records arrive one commit per push, so a record push starts no run and does not replace the waiting run of a merge. A gate test compares the list with `syncPathSet` over the config keys, so a moved `Plan directory` fails CI rather than starting runs again.

A head with no run reads `unknown`. The reading's walk then asks the ancestors, finds the newest concluded code commit, and part 1 covers the records above it. Without part 1, a burst of 6 run-less records would hold every merge until the next code push, and no code push comes while no merge lands. So part 2 alone does not suffice, and it lands after part 1.

**The bundle commit stays as it is.** `plot: build the board artifact` changes shipped code under `skills/plot/scripts/board/`. `plotPathSetOf` (`packages/fleet/src/shared/auto-merge.ts:323`) already counts the declared bundles as Plot paths, and the count is safe for three reasons:

- every `ci.yml` job that tests code runs `pnpm run build:board` before its tests (10 steps), so a CI verdict is a verdict on the source and on the bundles a build of that source produces;
- the bundle commit changes no source, so its parent's verdict covers the same source;
- `scripts/main-bundles.sh` builds from the pushed commit, and its `main` mode fails a run whose head is the build commit when a rebuild still differs, which catches a build that is not deterministic.

Part 2 does not ignore the bundle paths. A bundle push follows its merge within about 40 s; in the 10 bundle commits on `main` from 2026-12-04 to 2026-12-05 that carried a full run, the merge's own run had waited in `main-push` and the bundle's run replaced it and tested the merge. Ignoring the bundles would gain nothing there and would stop `main-bundles.sh main` from running on the build commit.

**fleetd reads a run-less bookkeeping head as quiet.** Two readers treat "no run" as a fault today. The revert arm skips a candidate whose runs read `green`, or `cancelled` where the commit changes only Plot data (`packages/fleet/src/shared/revert-start.ts:210`); a candidate with no run reads `unknown` and ends the episode at `exhausted`. It now skips a Plot-data candidate with no run in the same way. The default-branch refresh warns `default-branch check '<name>' matched no run` for every refresh of a head with no run (`default-branch-refresh.ts:455`); it now warns only where the head has at least one run. Both land before part 2, so no run-less head exists while they still read it as a fault.

**What each part gains, from the 2026-12-05 window.** Part 1 removes the stall at 15:37:04 to 15:38:16, about 1 to 5 minutes where a burst passes 5 commits. Part 2 removes a gates run from the slot, 6.5 minutes where a record push lands just before a merge, as `cbdc46316` did. Neither changes the 18 to 22 minutes a full run takes, so the target is a shorter cycle, not the 7 to 8 waiting PRs.

**Alternatives.**

- *A `State branch` for this repository.* Records would leave `main`, so no record push would reach the CI slot or the line. Rejected for this bug: Plot supports the key, but adopting it moves every plan, sprint and brief write in this repository to another ref, and every reader of those files here (the board, `/plot-deliver`, `plot-local-checks.mjs`, the gates) then reads a second ref. The bundle commit stays on `main` either way. That is an adoption decision with its own plan, and the Bitbucket repository that motivates the sprint would need the same decision separately.
- *fleetd batches its record commits per pass.* Fewer pushes, but each batch is still a push that starts a gates run in the slot and still adds commits to the line. On 2026-12-05 the 8 records came from 4 PR openings and 4 brief bookings across about 14 minutes, so per-pass batching (one pass is about 95 s) would have merged few of them. The records come from several writers (`brief-book.ts:208`, the PR recorder, the approve and sprint controllers), so a batch needs a queue between them. Rejected: more mechanism for a partial gain.
- *Only shorten the CI run of a bookkeeping push.* Dropping `corpus` from a plan-data-only push saves 3.4 of the 6.5 minutes and keeps the plan gates on every record. Rejected: the remaining 3 minutes still take the slot, and part 1 is needed in any case.

**The invariant.** A PR merges only onto a `main` whose code has settled green. Part 1 widens the depth, not the judgement: a commit with one path outside the set still refuses. Part 2 removes CI runs only from commits that change no code. The person's `unknown`-head bound in `mergeAt` is unchanged; it needs the tip to stand unchanged for `Checks wait` (3600 s), and a record push moves the tip and resets `headSince`.

**Plan data on `main`.** A record no longer gets a gates run of its own. The next run that tests code runs every gate over the whole tree, so a malformed plan file still turns `main` red, one code push later.

**Docs.** Slice 1 adds a sentence to CLAUDE.md's paragraph *"One hold reads a non-terminal answer…"*: a merge into the default branch passes a tip whose commits past a green `settled` commit, up to 50, change only Plot paths or the generated bundles. Slice 3 rewrites `ci.yml`'s comment *"The workflow is never skipped on a push"* (line 121) to name the ignored paths. Each slice that changes CLAUDE.md runs `./scripts/check-agents-md.sh --write`.

**Manifesto.** Git stays the source of truth: the path judgement reads first-parent diffs and never a commit's subject or author. The rule is a domain function over values, and the CI change is this repository's own configuration, not Plot behaviour an adopter inherits.

### Open Questions

- [ ] `[question-jenkins-adopter]` The sprint's Bitbucket repository runs Jenkins. Part 1 applies there unchanged. Part 2 is `ci.yml` only; the equivalent in that repository is a Jenkins `changeset` condition or a skip in its job, and it is that repository's decision. Should this plan name it as a follow-up issue there?
- [ ] `[question-memo-scope]` The per-sha memo for `commitFiles` lives in the fleetd process. `plot-ask.mjs merge` runs once per call and gains nothing from it. Is a 50-commit line read once per person merge acceptable at about 50 local `git show` calls?

## Slices

### Line depth

- `bug/a-bookkeeping-line-settles-at-any-depth` — `settledPast` and `readUnsettled` accept up to `ANCESTOR_WALK_DEPTH` commits past a green `settled`, and the fleet adapter memoizes `commitFiles` by sha <!-- tests: packages/domain/test/settled-past.test.ts cases that fail before the fix: a line of 6 bookkeeping commits covers the head; a line of 50 covers it; a line of 51 does not; a line of 6 with one code path does not; packages/domain/test/workflows-merge.test.ts: mergeAt merges past a 6-commit bookkeeping line and refuses default-branch-unsettled past one with a code commit; packages/board/test/unit/merge-ports-carry-plot-paths.test.ts: the 6-commit fixture interval now reads covered --> builds: a 50-commit bookkeeping line in settledPast → #3931

### Run-less heads

- `bug/a-run-less-bookkeeping-commit-names-no-culprit` — the revert arm skips a Plot-data candidate with no CI run as it skips a cancelled one, and the default-branch refresh warns about an unmatched check only where the head has a run <!-- tests: packages/fleet/test/unit/revert-start.test.ts: a red episode whose candidates are a run-less record commit and a red PR merge names the PR, where it answers exhausted before the fix; packages/fleet/test/unit/default-branch-refresh.test.ts: a head with no run writes no "matched no run" warning; a head with a run of another workflow still warns --> → #3936

### CI skip

- `bug/a-bookkeeping-push-starts-no-main-ci` — `ci.yml` `on.push.paths-ignore` lists the sync path set for this repository's config, and the comment at line 121 names it <!-- tests: test/reconcile/ci-push-paths-ignore.test.mjs (new): the paths-ignore list equals syncPathSet over the Plan directory, Active index, Delivered index, Sprint directory and release keys plus .plot/briefs/ and .plot/hold; it fails before the fix because the key is absent, and fails on a fixture config that moves Plan directory --> builds: the bookkeeping push filter → #3940

## Notes

- 2026-12-05: drafted from issue #3927. Measurements: `gh run list --workflow ci.yml --branch main` and `gh run view <id> --json jobs` for heads `a15db22bb`, `cc9f18bbb`, `cbdc46316`, `5f1c6b72c` and the four cancelled heads; fleetd's run log for PRs #3919 and #3911; `plot/review` status on #3919's head.
- Related: [`main-ci-runs-only-for-the-newest-head`](2026-11-21-main-ci-runs-only-for-the-newest-head.md) built the `main-push` group and the plan-data push selection; [`a-merge-into-main-waits-hours`](2026-11-30-a-merge-into-main-waits-hours.md) gave a person's merge the same `settledPast` rule.
