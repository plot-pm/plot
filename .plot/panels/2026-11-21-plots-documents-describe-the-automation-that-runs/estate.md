# Estate juror: plots-documents-describe-the-automation-that-runs

Juror lens: ESTATE (maintainer of code and docs). Subject: plan PR #3631, read from `.worktrees/review-plots-documents-describe-the-automation-that-runs`. Checked against `origin/main` at `e15c9d319` (2026-11-23 18:50).

Position: amend

## 1. Sprint goal fit

The plan serves the clause "a second operator follows Plot's own documents to an unattended run". A second operator who reads the README, the manifesto or `/plot-merge-queue` today learns that a person merges and that the fleet has no merger. fleetd merges most PRs of this repository. The station page is the one document that tells that operator which key moves each station to the fleet, so it is direct input to the goal.

Parts that serve the goal: the page (`docs/automation-spectrum-page`), the README and merge-queue corrections, the quickstart install section, the `plot-config.sh` key list, and the manifesto correction.

Parts that do not serve the goal: the `CLAUDE.md` lines 640 (test count), 681 (manual testing) and 781 (version), and `skills/plot/README.md:122` (no test suite). A second operator does not read them to reach an unattended run. They are true defects, but they are hygiene. They can stay in the plan only if they do not hold back the sprint. Today the slice that carries them waits on #3637.

## 2. Factual claims on current main

1. README stale lines `:25`, `:79`, `:114`, `:138-146`, `:156`, `:168`: TRUE. The lines are unchanged and the file has 254 lines.
2. `MANIFESTO.md:175`, `:176`, `:180`, `:205`, and the correction-note format at `:37`: TRUE.
3. `plot-merge-queue/SKILL.md:26` and `:84`, `intro-to-using-plot.md:179`, `fleet-user-test.md:7,19,96-99,278`: TRUE.
4. `CLAUDE.md:548` ("`merge` has no endpoint."), `:640` ("75 files"), `:681`, `:781`: TRUE. `package.json` is now 2.36.0, not 2.35.1. `test/reconcile/` holds 212 `*.test.mjs` files, not 211. Both are MOVED values with the same conclusion.
5. `build-resolve.ts` routes `jenkins` to `buildJenkins`, and its comment dates the connector to 2026-09-10: TRUE. The plan's lines `:27-28`/`:45-46` are close, and `buildFor` is at about `:39`. `CHANGELOG.md:74` for #3526 has MOVED to `:407` after the 2.36.0 release. Every CHANGELOG line citation in the plan has moved (#2961 `:1664`, #3085 `:1239`, #3461 `:590`, #3501 `:502`, #3186 `:1211`). The PR numbers still hold. The page must cite PR numbers and not CHANGELOG lines.
6. `plot-config.sh:240-242` CI entry "not yet read by the board": TRUE in content, but the phrase is wrapped over lines 241-242. Because of this, the acceptance line `grep -n "not yet read by the board" skills/plot/scripts/plot-config.sh returns nothing` passes on main today, before any change. The check proves nothing.
7. The 29 missing header keys: TRUE. `grep -cF` answers 0 for each of the 29 on main. The list is not complete: `Slice max runs`, `Agent max spend` and `Slice max spend` are documented (count 1 each), but #3698 adds `Slice max tokens`, and the page's station 4 row names no spend key.
8. Defaults: `Auto-dispatch` false and `Parallel agents` 3 (`fleet-settings-store.ts:72-73`), `Machine override` false (`:79`), switch file before config (`readSwitch`, about `:208-222`), `.plot/state/fleet-controls.json` (`:127`): TRUE. Worker loop `Checks wait` 1800, `Correction budget` 2 and `Worker bound` 28800: TRUE, MOVED to `worker-loop.ts:2817-2818` and `:2714`. fleetd `Checks wait` 3600: TRUE at `auto-merge.ts:386`.
9. `mergeIdentity` and `asksMergerApp`, where only `github` asks for the `Merger app` key and Bitbucket answers `host`: TRUE (`merge-identity.ts`, `merger-backend.ts`).
10. `FIXER_ATTEMPTS_BUDGET = 2` (`fixer-attempts.ts:5`), "fleetd never merges and never books a plan" (`release-tick.ts`, about `:69`), `--start-agents` in both unit templates (`units/README.md:184`): TRUE.
11. `fleetAutoWrites` takes no `startAgents` argument, and only dispatch is skipped on stop: TRUE. The signature now takes a `conversationHolds` parameter, and `stopped` skips dispatch only (`auto-writes.ts:39-46`, `:92-102`). The plan says that the fixer also "runs ... unless fleetd is stopping". The docstring says that dispatch, the fixer pass and the review pass start no agent once stopped, so that part holds.
12. `packages/domain/src/rules/fixer-scope.ts:125-153` (station 7 default): FALSE, the file is MOVED. `954030f91` renamed it to `packages/domain/src/rules/fleet-scope.ts`, with `fleetScopeRow` at `:125` and `fleetScope` at `:153`.
13. Station 6, "only for a PR in the active sprint's scope", and the global lever "Stations 6, 8 and 12 act only on what the one active sprint names": FALSE on main. The fixer plan `2026-11-20-the-fleet-fixes-every-red-or-conflicting-pr` is now Delivered. Its slice `feature/the-review-reads-the-fixer-scope` (#3646) merged `reviewPrNext` (`slice-pr-next.ts:687`), and `auto-review.ts` now selects through `fleetScopeRow`. The review follows the fleet scope (every open non-draft PR into the default branch or a `sprint/*` branch, with the stated exclusions), not the sprint. Only the merge arm (8) and the release tick (12) stay sprint-scoped. Notes item 188 predicted this, and it has now happened.
14. `docs/review-status-rollout.md:157` for `merger-app-missing` and `:129` for "unchecked with no Review app": MOVED. Line 129 now says "The writer is checked", and line 157 is the `Writer app` key-absent row. The page must cite the current anchors.
15. No `docs/automation-spectrum.md` and no `automation-spectrum` file on main: TRUE. Nothing the page proposes exists yet. `docs/review-status-rollout.md` and `skills/plot/units/README.md` hold parts of the station facts, and the page must link them, not copy them.

## 3. Slices

- `docs/automation-spectrum-page`: independent, and one agent run can do it. The done-when (14 rows, the contract test) is checkable. The test checks that each key exists and that its default equals `fleet-settings-store.ts`. That holds only for the six switch keys. Defaults that live elsewhere (`Correction budget`, `Worker bound`, `Main repair bound`, `Checks wait` 1800/3600) are not covered. The slice must name which defaults the test checks.
- `docs/readme-describes-what-runs`: independent of code, one run, greppable done-when. It overlaps #3633 on `README.md` and `skills/plot/docs/quickstart.md` (see 5).
- `docs/stale-self-description-corrections`: one run. It waits on `infra/root-entries-are-allow-listed`, which is now open as #3637, so the wait reads `waiting`, not `blocked`. The quickstart install rewrite in this slice duplicates step 2 of #3633 and is the part that serves the goal. The other parts are hygiene.
- `docs/plot-config-lists-every-key`: one run. It waits on `docs/config-comments-match-the-code`, now open as #3634 ("the Worker bound and Slice max runs comments match the code"). The done-when for the CI entry is a no-op (claim 6).
- `docs/manifesto-names-the-merge-arm`: small, and gated on a recorded go from both maintainers. The done-when is checkable.
- Nothing the slices build already exists. The fixer plan has moved the rows 6 and 7 already, so the page slice must not copy the table as drafted.

## 4. Open questions

Blocking before approval:

- `[question-manifesto-go]`: blocking for the manifesto slice only, because the plan already puts that slice last and defers it on a refusal. Recommended answer: approve part 1 and decline part 2. Part 1 corrects a false fact. Part 2 restates a principle as a default, and the default posture is the README's job, not the manifesto's.
- `[question-readme-merging-section]`: blocking, because the answer moves an edit between slices. Recommended answer: put the README section "Why merging stays yours" under the same maintainer go as the manifesto, and move it into the manifesto slice. The README section restates manifesto principle text, and one go must cover both.

Can stay open into implementation:

- `[question-page-drift]`: keep the page by hand with the contract test in this plan. A generated page is a separate plan.
- `[question-multi-repo-line]`, `[question-fleet-user-test-retire]`, `[question-release-approval-identity]`: none changes a slice boundary. The line stays until a maintainer answers.

## 5. Overlaps with related plans

- `a-guide-leads-from-install-to-the-first-autonomous-run` (#3633): both plans edit `README.md` ("Configuration" section, and the guide adds a link in "Start here") and `skills/plot/docs/quickstart.md`. The guide makes the quickstart's last line link the guide, and this plan makes it link the page ("Next: the board ... and what can run by itself"). The guide also states the plugin install from `README.md:33-38`, and this plan's quickstart rewrite repeats it. The guide also names Node 26 in `skills/plot/units/README.md`, which this plan puts out of scope. That is consistent. An order is needed: this plan's page lands first (the guide links it), and one of the two plans owns the quickstart rewrite.
- `github-refuses-a-merge-into-a-red-main` (Approved, `docs/plans/2026-11-23-...`): it adds a required `plot/main` status and edits `docs/review-status-rollout.md`. Station 8's "needs" list and the README replacement text for `:146` ("merges only after a passing review on the head") then miss the `plot/main` hold for a person's merge. If that plan merges first, station 8 must name `plot/main`. The page should say "a green, settled default branch, which GitHub also enforces as `plot/main` where the ruleset requires it", reading the state on the day the slice runs.
- `the-default-runner-has-a-spend-cap` (#3698, branch `idea/batch-the-default-runner-has-a-spend-cap`): it adds `Slice max tokens`, a key the `plot-config.sh` slice and station 4 must name if it merges first. Neither plan lists the other. Station 4 must also name the spend keys that are on main now: `Agent max spend`, `Slice max spend` and `Slice max runs` (`worker-loop.ts:2563`, `:2711`). The sprint goal asks for a spend cap, and a page of switches that leaves the cap out fails that operator.
- `the-fleet-fixes-every-red-or-conflicting-pr` (Delivered): it changed rows 6 and 7 and the scope lever (claim 13). No file conflict.

## 6. Required changes before approval

1. Correct station 6 and the "Scope" lever to current main. The review follows `fleetScopeRow` (`fleet-scope.ts`) since #3646, and only stations 8 and 12 read the sprint scope. Replace the `fixer-scope.ts` citation with `fleet-scope.ts`. Cite CHANGELOG entries by PR number, not by line.
2. Name the spend keys in station 4 and in the `plot-config.sh` slice: `Agent max spend`, `Slice max spend` and `Slice max runs` (on main), plus `Slice max tokens` if #3698 merges first. Add `plot/main` to station 8 if `github-refuses-a-merge-into-a-red-main` merges first. State the order against #3633 for `README.md` and the quickstart: the page lands first, and one plan owns the quickstart install section.
3. Fix the acceptance checks that pass on main today. The check `grep -n "not yet read by the board"` must match across the line wrap, for example `grep -n "not yet$"` with the next line, or a check that the CI entry names `build-resolve.ts`. Say which defaults the contract test checks against which source file, not only `fleet-settings-store.ts`. Also decide `[question-readme-merging-section]` now: the README merging section goes under the maintainers' go, in the manifesto slice.
