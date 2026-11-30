# Juror: contradiction

Position: amend

## Claims checked (path:line)
- HOLDS: `ci.yml:94` sets `cancel-in-progress: ${{ github.event_name != 'push' }}`, so false for a push.
- DOES NOT HOLD: the Motivation says "Each push cancels the CI run in progress". The `ci.yml` comment (about lines 72-80) says the opposite: `main-push` keeps the running run, and a newer push cancels the PENDING run before it starts. It cites a measurement dated 2026-11-21 (22 queued, 21 cancelled by hand) and rejects `true`. The 5 of 8 cancelled runs are pending runs superseded in the group, which is the designed behaviour. The plan's "yet 5 of 8 ended cancelled" treats as a surprise something the repo already explains.
- HOLDS: `settledPast` (`packages/domain/src/workflows/merge.ts:32,427`), `readUnsettled` (`merge.ts:33,670`, `auto-merge.ts:43,506`) and `plotPaths` (`auto-merge.ts:458`, `plotPathSetOf` at `:323`) exist. `plotPathSetOf` adds Plan dir, Active/Delivered index, Sprint dir, release dir and shipped bundle paths.
- HOLDS: `skills/plot/scripts/plot-push-main.sh` exists. It pushes bookkeeping to main, so it is a writer to main, but it does not set CI concurrency. The plan's "a `plot-push-main.sh` push that restarts the group" guess is a push like any other, not a separate mechanism.
- HOLDS: the sibling plan `docs/plans/delivered/main-merges-more-than-one-pr-per-ci-run.md` is Released and slice 1 built `settledPast` (#3508).

## Contradictions and settled decisions
1. `[question-cancel-source]` and slice 1 ask what cancels main runs. The repo answers: the `main-push` group cancels the pending run (`ci.yml` comment, 2026-11-21). The first lever ("fewer cancelled runs") is also fenced: `true` was measured and refused (median gap 1.9 min, run at least 19.9 min). Slice 1 should drop this question and keep only the second one.
2. `[question-person-retry]` proposes extending the `Checks wait` bound to a `pending` head. CLAUDE.md ("A Decision Reads The Index", default-branch-red paragraph) says the bound covers `unknown` only, writes no `settled`, and "does not cover a `pending` head", because `unknown` has no run to wait for and a `pending` head does. A pending head whose runs "end cancelled" is a different state; the plan does not say which reading a cancelled-run head produces. As written, the question contradicts the rule. Name the reading first (cancelled concludes as what?).
3. Sibling step 2 (delivered plan, line 63) already makes the reading ask again at the run's expected end instead of every 5 min (`REASK_MS`). The plan does not say whether the 5-hour wait predates or postdates that change. Check this before measuring.
4. Slice 2 "widens the rule only for commits whose paths cannot change what CI checks", with "the corpus tier with the shell's counterpart if one exists". The sibling plan (line 61) says bundle commits and plan files CAN turn main red (`main-bundles.sh`, `check-plan-headings.sh`) and are kept in the set deliberately, and it handles that with the picker (step 3). A widening here contradicts that, unless it is limited to paths with no check. The plan should state that bound and not leave it to the measurement. The "if one exists" is answerable now: the rule is TypeScript in `settled-past.ts` and `merge()`; `plot-ask.mjs merge` calls the same `mergeAt`, so no shell duplicate seems to exist. Verify by grep and say so.
5. `[question-batch-pushes]` (batch fleetd pushes) touches when a plan shows Delivered. It is a lifecycle write, so it meets "Master Agent Uses The Controllers" and the `plot-state-gate.sh` receipt rule. The plan should name that it changes no `State:` write path, or move the question out of scope.
6. The plan reaches "Gates Over Rules" only by implication: the fix slice has a replay test, which is a gate. Fine. No conflict.

## Slices and Changelog
- Slice 1 builds "a measurement table in this plan's Notes". That is a plan edit, not a shipped artifact, and `[question-cancel-source]` is already answered. It is acceptable only if it is cut down to question 2 and 4 (which commits fall outside `plotPaths`).
- Slice 2 names a replay test and a "waits: 20 minutes" bound, but the lever is undecided. Its output is "whatever the measurement supports", so it is not yet a slice that names something shipping.
- Changelog says "(Final wording follows the chosen approach.)", so it is not yet a description of what slices build. Fine for Draft, must be fixed before approval.
- The plan is not listed in the active sprint `fleet-runs-safely-alone.md` (grep found no #3724); no conflict.

## Read versus run
Read: the plan, `ci.yml` concurrency comment and line 94, `merge.ts`, `auto-merge.ts` hits, the delivered sibling plan (main-merges-more-than-one-pr-per-ci-run), the head of the bitbucket plan, the sprint file grep, `plot-push-main.sh` header, CLAUDE.md sections. Ran: grep and ls only. Did not run tests, `gh`, or fetch CI runs, so the 5-of-8 count is unverified.
