# Testability juror: a-guide-leads-from-install-to-the-first-autonomous-run

Position: amend

Lens: testability. Every claim below was read on `origin/main` (fetched 2026-11-23, head `e15c9d319`).

## 1. Sprint goal

- The plan serves the clause "a second operator follows Plot's own documents to an unattended run". The guide is the document the second operator follows, and steps 6-14 end at an unattended run.
- It does not serve "that run has a spend cap and a delivery measure". The spend cap appears only as `[question-first-run-cost]`, and the delivery measure appears nowhere. No step sets `Slice max tokens` (draft PR #3698) or `Slice max spend`, and no Check line reads a delivery measure.
- The slice that proves the goal clause, `docs/adoption-guide-second-operator`, is deferred. With it deferred, the plan can be delivered while no second operator has run the guide, so the plan cannot show the goal met.

## 2. Load-bearing claims on current main

- `docs/review-status-rollout.md:19-23`, release step "has no instrumentable call site": true, lines 19-23 (the string is at line 20).
- `docs/review-status-rollout.md:87-92`, "Open question, not yet resolved" about pinning: true, lines 87-92.
- `docs/review-status-rollout.md:132-141`, ruleset rule "deliberately **not yet added**": true, moved by one line; the string is at line 137, the paragraph is lines 133-141.
- `skills/plot/units/README.md:33` and `:96`, "the daemon needs Node 24": true, both lines; `.nvmrc` reads `26`.
- `release-tick.ts` starts the review through `startReview` and logs `skipped: auto-review-off`: true (`packages/fleet/src/shared/release-tick.ts:46`, `:65-67`, `:130`).
- Passkey RP id `localhost` and the "works only on http://localhost:<port>" notice: true (`packages/board/src/server/passkey.ts:17`, `packages/domain/src/rules/passkey-settings.ts:23`, `:45`, `:52`, `:58`).
- `merger-app-missing` hold: true (`packages/domain/src/rules/merge-identity.ts:12`, `:40`). `App key '<key>' is not usable`: true (`app-key-start-lines.ts:33`).
- `no-active-sprint` / `multiple-active-sprints`: true (`packages/domain/src/rules/sprint-scope.ts:10-11`, `:94-95`).
- `worker-prompt.sh:187` bypass mode: moved, the flag is at line 188.
- `plot-board-probe.sh:29-32` git 2.42: true (line 31). `skills/plot-board-setup/SKILL.md:15` 2.42: true.
- `skills/plot-board-setup/SKILL.md:689-694` pointer to the rollout page: moved, the link is at line 693. `skills/plot-init/SKILL.md:689`: true.
- `docs/fleet-user-test.md:59` git 2.38: moved, line 58.
- `.gitignore` line 30 lists `.plot/state/`: true.
- `plot-config.sh:70` (`Agent settings`), `:163-168` (spend keys), `:255` (`Merge checks`): true.
- `/plot-fleet --once`, `--start [N]`, `--restart`: true (`skills/plot-fleet/SKILL.md:40-42`). `/plot-sprint <slug> commit` and `start`: true (`skills/plot-sprint/SKILL.md:55-56`).
- `RELEASING.md:50` and `:58-60`: true.
- No `docs/adoption-guide.md` exists on main, and no other install-to-fleet guide exists: true. The slice builds nothing that already exists.

Net: no false claim found; four citations drifted by one or a few lines. The guide's own text repeats many `file:line` sources (step 1 "Source:" lines, step 3, step 10), and those drift at the same rate, with no check that notices.

## 3. Slices: independence, size, done-when

- `docs/rollout-page-matches-the-ruleset`: small, one agent run. Done-when is mostly objective: the three absent strings and `grep -n "Node 24"` are mechanical. "The rollout page states that fleetd's release step writes `plot/review` ... and that the ruleset pins `plot/review`" is a prose judgement; name the exact sentence or a string a test can find. The greps run once by hand; no test keeps them from coming back.
- `docs/adoption-guide-page`: one agent run, depends on slice 1 for correct sources. The acceptance list is close to mechanical (four headings in order, fourteen steps with Do and Check lines, links resolve, `/plot-` names are skill directories, no numeric App id, `Open question:` blockquotes), but no slice names the test that asserts it. A reviewer has to perform each check by hand, and a later edit can break each one silently. Compare #3631, whose page slice names `test/reconcile/automation-spectrum.test.mjs`.
- The acceptance "every `/plot-` command that the guide names is the name of a directory under `skills/`" passes for a wrong flag. `/plot-fleet --restart` exists today; a renamed flag would still pass. The check should also assert each `--flag` occurs in that skill's `SKILL.md`.
- No acceptance checks that the guide's `## Plot Config` keys (`Auto-dispatch`, `Auto-review`, `Merger app`, `Writer app`, `Review app`, `Merge checks`, `Review required since`, `Sprint owner`, `Board port`, `Agent settings`) are keys the code reads. A key renamed in code leaves the guide wrong and every check green.
- No acceptance ties the guide's "Node 26" to `.nvmrc` or its "2.42" to `plot-board-probe.sh`. Those two numbers are the exact drift that slice 1 corrects elsewhere.
- `docs/readme-links-the-adoption-guide`: small. Done-when is a link presence, checkable. It conflicts with #3631 (section 5).
- `docs/adoption-guide-second-operator`: deferred, and its done-when ("fold the corrections and answers") has no objective end. It needs a record a reviewer can read: a dated run record naming each step as passed or failed, the merged PR number of the first autonomous run, and a count of `Open question:` boxes left.
- Acceptance "After the plan that corrects the merge documentation has delivered its automation page, the guide links that page" belongs to no slice and has no fixed time. At `/plot-deliver` it can be neither true nor false.
- Acceptance items that hold "until the last slice merges" invert when the deferred slice never runs, so the state at delivery is ambiguous.

## 4. Open questions

Blocking before approval, with a recommended answer:

- `[question-guide-path]`: keep `docs/adoption-guide.md`. A test names this path, so it must be fixed first.
- `[question-deferred-slice-after-delivery]`: undefer the second-operator slice inside this sprint and give it the run record above as done-when. The sprint goal needs that run.
- `[question-first-run-cost]`: add a step that sets the slice cap (`Slice max tokens` from #3698 where it has landed, otherwise `Slice max spend` for the SDK runner) with a Check line that reads the cap back through `plot-config.sh get`. The sprint goal names the spend cap.
- `[question-automation-page-order]`: move the automation-page link into `docs/readme-links-the-adoption-guide` and annotate it `waits:` on #3631's `docs/automation-spectrum-page`. That removes the timeless acceptance item.
- `[question-rollout-page-overlap]`: slice 1 waits on `docs/the-repository-requires-plot-main` (plan `github-refuses-a-merge-into-a-red-main`, Approved), and step 12 lists `plot/main` among the required checks.
- `[question-node-lines-beyond-units]`: yes, correct all of them in slice 1, and assert with one grep that no file under `skills/` says `Node 20` or `Node 24` as a requirement.
- `[question-writer-app-or-state-branch]`: blocking for step 10-12 text. Recommend: the guide names both, with the Writer App as the path this repository runs, and one sentence for `State branch`.
- `[question-publish-bypass-permissions]`: blocking because step 6 states it publicly. Recommend yes; it is a fact of the shipped prompt.

Can stay open into implementation: every "Second operator" question (they are the guide's `Open question:` boxes by design), `[question-stop-at-level-3-first]` (the level-3 stop line exists either way), `[question-publish-headless-gap]`, `[question-writer-app-as-default]` once the writer question above has an answer.

## 5. Overlaps with related plans

- `plots-documents-describe-the-automation-that-runs` (#3631): its slice `docs/stale-self-description-corrections` replaces the install section of `skills/plot/docs/quickstart.md` and states the quickstart "adds no link to a fleet guide"; this plan's slice 3 makes the quickstart end with a link to the guide. Direct conflict in `skills/plot/docs/quickstart.md`.
- #3631's `docs/readme-describes-what-runs` edits `README.md` and links `docs/automation-spectrum.md` from "Configuration"; this plan's slice 3 links the guide from the same section. Same file, same section. #3631 also edits `docs/fleet-user-test.md`, which this plan cites.
- #3631 owns "which steps run by themselves"; this plan's level table (column "What runs by itself") restates it. That breaks the plan's own "one page owns each fact" rule.
- `github-refuses-a-merge-into-a-red-main`: its slice `docs/the-repository-requires-plot-main` edits `docs/review-status-rollout.md`, as slice 1 here does, and adds `plot/main` to ruleset `main` (24412719). Step 12 and the live-ruleset fact (Motivation, `validate` and `plot/review` only) become stale when it lands.
- `the-default-runner-has-a-spend-cap` (#3698): adds `Slice max tokens`; the guide has no step for it. `delivery-is-measured-from-the-plan-files` (#3698): the guide has no step that reads the measure.

## 6. Required changes before approval

1. Name a test in `docs/adoption-guide-page`, for example `test/reconcile/adoption-guide.test.mjs`, that asserts the acceptance mechanically and keeps it true: the four level headings in order; fourteen numbered steps each with `Do:` and `Check:`; every relative link resolves; every `/plot-*` name is a skill directory and every `--flag` occurs in that skill's `SKILL.md`; every backticked config key occurs in `skills/plot/scripts/plot-config.sh` or `fleet-settings-store.ts`; the guide's Node major equals `.nvmrc` and its git floor equals `plot-board-probe.sh`; no 6+ digit number; the `Open question:` box count equals the open "Second operator" items. Fold slice 1's absent-string and `Node 24` greps into the same file or a sibling test, and drop `file:line` citations from the guide text (paths only).
2. Resolve the file conflicts with #3631 and `github-refuses-a-merge-into-a-red-main` before approval: decide who owns the quickstart's last line and the README "Configuration" link, add `waits:` annotations (slice 3 on `docs/automation-spectrum-page`; slice 1 on `docs/the-repository-requires-plot-main`), replace the timeless "after the other plan has delivered" acceptance with a slice-owned one, and list `plot/main` in step 12.
3. Make the plan carry the whole sprint goal: add a step that sets and reads back the slice spend cap and a step whose Check reads the delivery measure, each linked to its plan; undefer `docs/adoption-guide-second-operator` and give it an objective done-when (a dated run record with each step passed or failed, the merged PR number of the first autonomous run, and the count of remaining `Open question:` boxes).
