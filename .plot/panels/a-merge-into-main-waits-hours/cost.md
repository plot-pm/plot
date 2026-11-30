# Juror: cost

Position: amend

## Claims checked (path:line)

- HOLDS: `settledPast` exists, `packages/domain/src/rules/settled-past.ts:~45`. It accepts at most `ANCESTOR_ASKS_MAX` (5) commits past `settled`, every one inside the path set, and it fails closed on an unread diff or a `..` path.
- HOLDS: `readUnsettled` is `packages/domain/src/workflows/unsettled-line.ts:20`. `mergeAt` uses it at `workflows/merge.ts:666-672`, and only `if plotPaths !== undefined`.
- HOLDS: the `Checks wait` bound applies to an `unknown` head only; `merge.ts:288-292` says "a `pending` head does not qualify". This matches `[question-person-retry]`.
- DOES NOT HOLD (premise): the plan says `cancel-in-progress` is false for a push "yet 5 of 8 runs ended cancelled" and lists the cause as unknown. `.github/workflows/ci.yml:71-76` and `:92-94` already answer it. A `main` push shares group `main-push` with `cancel-in-progress: false`. GitHub keeps one running run plus one pending run, and a newer push cancels the PENDING run. With a push every ~10 min and a ~20 min run, 5 of 8 cancelled is the expected result. The comment cites a measurement from 2026-11-21 (22 queued, 21 cancelled by hand). The "second workflow / plot-push-main.sh restarts the group" hypotheses are weak: `plot-push-main.sh` only pushes and classifies (header, lines 2-51), and `build-bundles.yml` pushes commits, not runs.
- PARTLY: `plotPaths` is wired in `fleet/src/shared/auto-merge.ts:458,492`. My grep found no `plotPaths` in `packages/board/src`, so `plot-ask.mjs merge` may bundle it from fleet. I did not check the bundle. Slice 1 must confirm the person path passes it. If it does not, that alone explains the 30 refusals.

## Cost and safety

- A cancelled pending run is a commit that never gets its own CI result. The plan's second lever (widen `settledPast`) therefore merges onto a tip whose own run never completed. The safe cases are the bookkeeping paths of the earlier plan, whose paths are already in `plotPaths`. A widened set (delivery or bundle commits outside `plotPaths`) adds code paths that CI never checked on that tip. The plan says "only for commits whose paths cannot change what CI checks". That is the right bound, but it is a sentence and not a criterion. It needs a testable one: for example, exclude any path that `select` in `ci.yml` maps to a suite, and add a corpus test for it.
- The plan names no red-main bound. Existing guards keep a red reading holding (`default-branch-red`, CLAUDE.md "One hold reads a non-terminal answer"), and `settledPast` sits behind the red check. The plan should state that the widened rule never applies when `settled` is red or the reading is stale (older than `Checks wait`). It should also state that the cap of 5 commits stays.
- CI minutes: lever 1 (cancel less) could mean `cancel-in-progress: false` with more runs finishing. That is more minutes, not fewer, and the plan does not price it. Lever 4 (batching fleetd pushes) costs attention and changes when a plan shows as Delivered. It is correctly an open question, but it should be marked out of scope or priced. The 20-minute CI run per pushed commit is the existing spend, and a rejected batching saves nothing.
- Attention: the measurement slice costs a person's reading of the runs. This is cheap, and the plan is honest about it.
- Blast radius: the merge decision gates every PR into main and the release PR. An error here merges onto red main (irreversible without a revert). The plan has no rollback or per-slice size line.

## Repo already answers / settled decisions

- `[question-cancel-source]` is answered by `ci.yml:71-94` (pending superseded under `main-push`). Close it, and have slice 1 verify with run data and not discover.
- The plan `2026-11-17-main-merges-more-than-one-pr-per-ci-run` (State: Released, v2.35.0) already settled "bookkeeping and bundle commits do not restart the wait" and the 5-commit cap. The new plan must say what is left: a pending run superseded and never concluding, so `settled.sha` trails by more than 5 commits or by commits outside the set. The Motivation points this way but never states the 5-commit cap (10-min pushes over a 20-min run gives 2-3, so the cap is probably not it).
- 3724's 3-minute retry cadence versus fleetd's 45 s is a polling difference, not a rule difference. The plan could consider a person's merge arming a watch. It does not mention this.

## Slices and Changelog

- Slice 1 ships a measurement table in the plan's Notes: it builds a document, no code. It is a fair slice, but it is a spike dressed as a branch.
- Slice 2 "apply the lever the measurement supports" names no artifact. The test it names (a replay of the 2026-11-24 sequence) is concrete. The change is not.
- Changelog "Final wording follows the chosen approach" is a placeholder. It describes no built thing, and it blocks approval.

## Read versus run

Read: the plan; `ci.yml` 60-94; `settled-past.ts`; `merge.ts` 218-292, 520-530, 660-675; `unsettled-line.ts` head; grep of `plotPaths`; the first 60 lines of the sibling released plan; the headers of `plot-push-main.sh`; the sprint file (grep only). Not read: the bitbucket sibling beyond its header; the CLAUDE.md paragraph (given in the prompt). Ran: grep, ls, git log only. No tests, no `gh` run data, so the 5-of-8 figure is unverified.

## Named changes for approval

1. Mark `[question-cancel-source]` answered from `ci.yml:71-94` and rewrite lever 1.
2. State the red-main bound for any widened rule: no effect on a red or stale reading, 5-commit cap kept, path criterion testable, corpus test.
3. Price the CI-minute effect of any lever 1 change, or drop lever 1.
4. Confirm `plot-ask.mjs merge` passes `plotPaths`.
5. Replace the Changelog placeholder.
