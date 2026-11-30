# Juror: deliverable

Position: amend

## Claims checked (rubric 1)
- HOLDS: `cancel-in-progress` is false for a push. `.github/workflows/ci.yml:94` reads `${{ github.event_name != 'push' }}`. The `main` push group is `main-push` (`ci.yml:92`, comment `ci.yml:72-77`).
- HOLDS: `settledPast` exists (`packages/domain/src/rules/settled-past.ts`, tests in `packages/domain/test/settled-past.test.ts`). It accepts commits whose paths all lie in the path set and refuses more than `ANCESTOR_ASKS_MAX` commits.
- HOLDS: `readUnsettled` is imported at `packages/fleet/src/shared/auto-merge.ts:43` and called at `:506`. `plotPathSetOf` is at `:323`. The plan's name `plotPaths` is the local variable at `:458`, not an exported name.
- HOLDS: `default-branch-unsettled` is a refusal in `packages/domain/src/workflows/merge.ts:56`. `unknownHeadBound` at `:221` applies only to a head reading `unknown`.
- HOLDS: `plot-push-main.sh` exists in `skills/plot/scripts/`.
- NOT HOLDING as stated: the plan says the first slice must find what cancels runs, as if the cause were open. The `ci.yml:72-77` comment states it: with `cancel-in-progress: false`, "a newer push cancels the pending one before it starts". The comment also records the 2026-11-21 measurement (22 queued, 21 cancelled by hand). Commit 8f40afb6f (2026-11-22) added `main-push`. Commit df73b7222 (2026-11-23) made a bookkeeping push run only the gates. Both predate the 2026-11-24 window the plan measures. The 5 of 8 cancelled runs are therefore most likely pending-run replacement, not an unknown source. The plan never mentions that it measures after these two changes.
- NOT HOLDING: the Approach calls the cancel-source slice "first" and the `settledPast` slice "second". Only two slices exist: Measurement and Implementation.

## Already settled or duplicated (rubric 2)
- `[question-cancel-source]` is answered by `ci.yml:72-77` (pending-run replacement in `main-push`).
- The sibling plan `2026-11-17-main-merges-more-than-one-pr-per-ci-run` already settled `plotPaths` membership. Its Open Question "A plan-file commit..." keeps plan paths in the set. Its Done When covers the `settledPast` cases. The 2026-11-24 failure may be a deployed-version gap (fleetd or the board running an older bundle) rather than a rule gap. The plan does not rule this out.
- `[question-person-retry]` has a partial answer in `unknownHeadBound` (`merge.ts:221-230`), which excludes `pending`. The plan's question restates this without citing it.
- `[question-batch-pushes]` is a design decision with a stated cost. It belongs in the Design, not in a measurement slice.

## Deliverable lens
1. Slice 1 ships a "measurement table in this plan's Notes", which is a doc edit and not a shipped artifact. That is acceptable only if the plan says what a finding changes. Given the answer in `ci.yml:72-77`, the slice may be a short check and not a branch.
2. Slice 2 is NOT buildable before slice 1's answer is known. Its text is "apply the lever the measurement supports", so its content is undefined. It is not a slice until it names the lever. Possible levers (batch pushes, widen `plotPaths`, cancel policy, `pending` bound) differ in code area, tests and risk.
3. The named test is only partly checkable. "Replays the 2026-11-24 commit sequence" has no fixture source. The commits would need to be recorded in slice 1's table. "Expects a settled tip within one CI run" gives no checkable value, because the reading depends on CI timing. The test name, location and the exact `mergeAt` input and expected refusal or admission are missing. The trailing "waits: 20 minutes" is unexplained.
4. Changelog: "(Final wording follows the chosen approach.)" is a placeholder. It describes no build. It is a claim of outcome ("no longer waits hours") that no slice can show, because slice 1 builds a table and slice 2 builds an unnamed change.
5. The sprint doc `fleet-runs-safely-alone.md` does not list this plan (grep for `3724` and the slug returned nothing). Sprint membership is unresolved.

## Amend by
- Replace `[question-cancel-source]` with the `ci.yml:72-77` finding. Say that measurement must be rerun on runs after 2026-11-23.
- Make Slice 2 a named build, for example "a tip that trails `settled` by a pending-replaced run counts as settled", or make slice 1 a gate: no slice 2 until slice 1 names the lever.
- Name the replay test: file, fixture (commit list with paths), expected `mergeAt` result.
- Write the Changelog from what the slices build.

## Read versus run (rubric 4)
Read: the plan, `ci.yml` 60-100, `settled-past.ts`, `auto-merge.ts` excerpts, `merge.ts` excerpts, the head of `plot-push-main.sh`, the sibling 2026-11-17 plan's Done When and Open Questions, and commit messages of 8f40afb6f and df73b7222 (via `git log -S`). Ran: grep, `git log`, `git show -s`. Did not read: the other two siblings in full, the template, or issue #3724. Did not run tests.
