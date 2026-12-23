# Operator juror, round 2

Position: amend

Lens: what a person running the fleet and the board sees and does before and after each change; refusal, board and log wording; whether a failure can read as success; rollback.

`origin/main` is `4f27712ec`, the commit the plan names as its re-read point, so every citation below was read on the code the plan describes.

## (a) Defect statements and citations

The operator-visible defects hold as stated on `origin/main`.

- `PlanSourceLine.tsx:150` passes `frozen ? receivedAtRef.current : now`, so a frozen line drops back to the server's last age. `pagePlanRefAgeSeconds` (`rules/plan-ref-age.ts:38`) clamps the elapsed time at 0, so passing `now` cannot show a negative step at the freeze.
- `fleet.ts:2464` keeps `entry.issueSets` only for the same connector, `:2491` carries the "keeps its last good value" comment, `:2500-2503` clears on `'none'`, and `:2672` returns `'memory'` on `plans === null`. The citations are true.
- `main-checkout-write.ts:42` holds `reset`, `:105-107` has no `reset` arm and reads `git tag` only with `-l`/`--list`, `:668-674` is the comment and `RESET_LINES`, `:684` is `commonRefusalLines`, `:777` is `strandingResetRefusal`. The test loop at `main-checkout-write.test.ts:532` sits in the `strandingResetRefusal` block that opens at `:511`.
- `workflow-phases.ts:69-75` splits members on `,` after it takes the name, so `Build, Test = plan:approved` is one phase named `Build, Test`.
- `plot-reject/SKILL.md:125-129` promises `merged: #54 #55`, step 3 (`:75-91`) prints only `found`, `none` or `unaskable`, and `:132-135` claims `State: Rejected` and `withdrawn`. `plot-host.sh:4079-4130` prints one `number<TAB>base<TAB>sha<TAB>mergedAt` line per merged PR and exits 3 on a failed question.
- `plot-sprint-release.sh:142` scores `withdrawn` only for `rejected|superseded`, else `true` only for a link in `delivered/`. The plan's sentence is right, but it names the function `plot_delivery`; the function is `plan_delivery` (`:132`).
- `schema.ts:4743-4752`, `fleet.ts:8944-8948`, `gate.ts:1404`, `plot-boardctl.sh:65`, `skills/plot-board/README.md:150`, `plot-implement/SKILL.md:294` and `docs/review-status-rollout.md:17` read as the plan says. `GH_PAGE_ROWS` (`listing-page.ts:99`) and `ISSUE_PAGE_ROWS` (`issue-index.ts:20`) are both 100.
- `[decision-phase-comma]` calls `declaredPhaseMap` "the board's only reader". It is the only reader of `parsePhaseMap`, but it has three callers: `board.ts:3150` shows the refusal, while `discovery-lanes.ts:105` and `fleet.ts:8998` take only `map` and fall back to the default phases with no line of their own. The operator sees one refusal line for the whole board, which is enough, but the Changelog's "the board shows the default columns" understates that the fleet's phase reading and the discovery lanes change too.

## (b) Approach and new defects

- **`[decision-reset-lines]` makes the disposable worktree the only allowance in every unmarked refusal, the proven-skew refusal included.** `mainCheckoutWriteRefusal` drops the "route it through a disposable worktree" sentence where `provenSkew` holds, because that sentence sent #2725's agent around the refusal instead of reporting it (#2728; PR #4097 keeps that drop and its test at `not.toContain('disposable worktree the way plot-dispatch.sh')`). `RESET_LINES` already carries "or a re-cut in a disposable worktree" into the skewed case today, so the defect is old. After this plan, `commonRefusalLines` "allows only a re-cut in a disposable worktree", so a skewed agent that ran `git commit` reads one `Allowed:` sentence, and it names the route #2728 removed. The existing skew test matches only the bookkeeping phrase and passes. The operator then sees an agent that worked around a stale spawner instead of a `PLOT-BLOCKED` report, which reads as success.
- **`[decision-offline-none]` holds.** On a connector change `kept` is null, the index path reaches `ticketPlansOf`, and `'none'` clears the earlier connector's rows; on the same connector `'memory'` keeps the rows under the failure line. Two precision points. First, the sentence "`kept === null` means that no read of this connector has answered in this process" is not exact: a failed read also sets `entry.issueSets` (`:2492`), so after one failed poll of a new connector `kept` is the failure stub, not null. The behaviour is still right, because the first poll already cleared the rows. Second, `connector` falls back to `gitHost` where `tracker.spender()` fails (`:2462`), so on a Jira-tracked board a failed spend read changes the connector word for one poll, and if the issue read and the plan read also fail in that poll, the rows clear. The case is narrow and the failure line still shows; the plan does not need to change for it, but its test should not claim that only a real connector change clears.
- **`[decision-tag-reads]` holds**, and the round-1 disagreement is resolved without loss: `git` itself puts `git tag` in list mode for the filters and `-n` and not for `--sort` or `--format`. A misread costs in the safe direction for every case the plan lists: a forgotten value-skip turns a read into a refused write, never a write into a read.
- **`/plot-reject` leaves one operator-visible line on the missing source.** Step 7's summary (`SKILL.md:167`) prints `Branches built: M/N (list merged PRs: #54, #55)`, from the same source as `merged:` and `prs_merged`. The plan fixes the annotation and the JSON and leaves the summary, which is the line the person reads. With a failed lookup it gives no rule, so an empty list reads as "none merged".
- **The JSON shape for a failed lookup is not one shape.** `"prs_merged_unaskable": "<branch>"` "for each branch whose lookup exited 3" gives a string key one value per branch. Two failed branches need an array. And `"prs_merged": null` for the whole list discards the numbers that the other branches did answer; say so, or keep the answered numbers beside the unaskable list.
- **`pr-merge-dest` and step 3 can disagree.** The GitHub arm keeps only PRs with a `mergeCommit` (`plot-host.sh` `select(.mergedAt != null and .mergeCommit != null)`), so a branch step 3 reads `found` can return no line. The plan's rule "an empty `merged:` means only that the host answered that no PR merged" then contradicts the `found` beside it. A sentence for this case is enough.
- **The domain slice's changeset names no skill bump.** It changes the main-checkout gate's reads and refusal text, which ship to every adopting repository through the plot skill's gate bundle. PR #4097, the same gate's last change, bumps `plot: patch`. The contracts slice bumps `plot` for `skills/plot/scripts/`; the domain slice reaches the same scripts through the bundles.
- Rollback holds. The four slices touch disjoint files, no slice writes state that outlives a revert, and the domain slice's `waits:` names `bug/an-absent-spawn-contract-blames-no-spawner`, which `docs/plans/2026-12-08-an-absent-spawn-contract-blames-no-spawner.md` declares, so the pulse reads it as a real prerequisite and not as `blocked` on an unknown branch.

## (c) Slices and tests

- Fails-first holds by reading for: the frozen-age browser case (the age rises with the ticked seconds only after the fix), the `:366` case loosened to `>= 5`, `read-ref.test.mjs`'s `fleet.error === null`, the earlier-connector case in `offline-issue-rows-into.test.ts`, both `plot-plan-meta.sh` fixtures (overlay overwrite and non-overlay `"deferred":false` with a reason), `host.test.mjs`'s `nextPageToken=`, the `main-checkout-writers.test.mjs` call shape, `cross-host-pr-reference.test.mjs` with an inherited `PLOT_HOST=github`, the tag and notes reads, the reset split and the phase comma.
- The same-connector case in `offline-issue-rows-into.test.ts` passes before the change: the rows stay today too. That is right for a regression guard, but the slice must build it with `kept.rows` null and a matching index, because with `kept.rows` set `offlineIssueRows` answers `'memory'` before `ticketPlansOf` runs and the test never reaches the line it guards.
- Missing: a skewed `mainCheckoutWriteRefusal` asserts no disposable-worktree allowance (see (b)). Missing: `git tag --format=x v1` reads as a write, the one non-list value option the tests do not name.
- The prose slice has no test for `/plot-reject`'s failed-lookup sentence; `check-skill-script-paths.sh` proves only that `pr-merge-dest` exists. Reading the text in review is the check, and the slice says so.

## (d) Round-1 amendments

1. Applied. `PlanSourceLine.tsx:150`, `fleet.ts:2428-2430`, `:2491` (the moderation's `:2479` is the `unaskable` branch's `entry.issues = []`; `[decision-panel-round-1]` corrects it rightly), `:2672`, `plot-open-pr.sh:238`, `:777` and the `:532` loop in the `:511` block.
2. Applied in substance: the allowance sentence leaves the shared lines, both strings are asserted absent, and the `:668` comment is named. It introduces the skew-case problem in (b).
3. Applied. Value-taking options named, both value forms consumed, `--sort` outside list mode, `--ref` consumes its value, and the corrected write case `git notes --ref list add` is right.
4. Applied. The decision states both constants are 100, the Changelog no longer lists it as behaviour, and the fails-first test is a source test.
5. Applied. Same-connector rows stay, and both cases have a test.
6. Applied.
7. Applied. The replacement line keeps one line, writes an empty reason for a non-deferred branch in non-overlay mode, and keeps a heading's reason in overlay mode; two fixtures.
8. Applied.
9. Applied. The refusal lives in `parsePhaseMap`, and the Changelog names the default columns and the refusal line.
10. Applied for step 5 and the automation output; not for step 7's summary (`SKILL.md:167`), which reads from the same missing source. `withdrawn` checked, Model Guidance kept with a reason.
11. Applied. All four questions are closed, two moved to "Not covered", and `[decision-every-stays]` keeps the ending texts.
12. Applied, by moving the work to the domain slice.
13. Applied. The domain slice is last and waits on #4097's branch, with the reason.
14. Applied, but the domain slice's "no skill bump" departs from #4097's `plot: patch` for the same gate.

`[decision-panel-round-1]` holds on both disagreements; its citation correction is true.

## (e) Amendments required before approval

1. `[decision-reset-lines]`: state what the proven-skew refusal allows. Either `commonRefusalLines` carries the reset explanation with no allowance and the non-skewed text keeps its existing disposable-worktree sentence, or the disposable-worktree allowance is dropped where `provenSkew` holds. Add a test: a skewed `mainCheckoutWriteRefusal` contains no "disposable worktree".
2. `/plot-reject`: add step 7's summary line (`SKILL.md:167`) to the finding, with the same `unaskable` rule as `merged:`.
3. `/plot-reject` automation output: make `prs_merged_unaskable` an array of branch names, and state whether `prs_merged` keeps the numbers the answered branches gave.
4. `/plot-reject`: state what to write where step 3 reads `found` and `pr-merge-dest` prints no line.
5. The domain slice's changeset: bump `plot: patch`, as #4097 does for the same gate, or state why a gate change shipped through the skill's bundle bumps no skill.
6. Correct `plot_delivery` to `plan_delivery` (`plot-sprint-release.sh:132`).

Non-blocking: name the fleet's phase reading and the discovery lanes in the Changelog's phase-comma line; add `git tag --format=x v1` as a write case; build the same-connector offline test with `kept.rows` null and a matching index.

## (f) What I read and what I ran

Read, on `origin/main` (`4f27712ec`) with `git show` and `sed -n`: `fleet.ts` `:2420-2510`, `:2635-2685`, `:8940-8950`; `offline-issue-rows-into.test.ts` whole; `PlanSourceLine.tsx` `:60-165`; `plan-ref-age.ts:32-40`; `plan-source.browser.test.ts:340-380`; `main-checkout-write.ts` `:36-50`, `:95-135`, `:655-800`; `main-checkout-write.test.ts:505-540`; `workflow-phases.ts:40-110`; the callers of `declaredPhaseMap`; `plot-reject/SKILL.md` `:30-200`; `plot-host.sh` `:105-112`, `:1115-1128`, `:4079-4130`; `plot-sprint-release.sh` `:50-100`, `:130-145`; `plot-plan-meta.sh:1000-1022`; schema.ts `:4740-4753`; the single lines cited in `tracker-github.ts`, `tracker-shell.ts`, `listing-page.ts`, `issue-index.ts`, `gate.ts`, `plot-boardctl.sh`, the plot-board README, `plot-implement/SKILL.md` and `review-status-rollout.md`. Read the plan, `panel.md`, the round-1 `operator.md` and `git show e57275c8d --stat`.

Ran: `git fetch -q origin main`; `gh pr view 4097` (open, seven files) and `gh pr diff 4097` filtered for the refusal text and its changeset; `git grep` for `offlineIssueRowsInto`, `parsePhaseMap`, `declaredPhaseMap`, `plot-registryd`, `waits:` and the waited branch's plan. The worktree has no `node_modules`, so I ran no test. Every fails-first judgement in (c) rests on reading.
