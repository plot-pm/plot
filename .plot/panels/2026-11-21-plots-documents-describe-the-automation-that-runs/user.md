# Juror: USER lens

Plan: `docs/plans/2026-11-21-plots-documents-describe-the-automation-that-runs.md` (PR #3631). Checked against `origin/main` at `e15c9d319` on 2026-11-23.

Position: amend

## Reading position

A second operator who has never run the fleet reads `docs/automation-spectrum.md` to answer three questions: what runs by itself, what it costs, and where a person steps back in. The plan answers the first question well. It does not answer the second, and it answers the third only by implication.

## 1. Fit with the sprint goal

- The page serves "a second operator follows Plot's own documents to an unattended run". Today the README, the manifesto, the merge-queue skill and the intro tell that operator that a person merges, while fleetd merges 341 of the newest 400 PRs. A reader who trusts the documents would not expect an unattended merge, and would not know how to stop one.
- The two-tier split (Plot without a fleet, then the fleet) and the published bundle (`[decision-bundle-is-published]`) are the most useful parts for this reader. The page names the automation that has no switch, and it names the only ways back to a person.
- The page does not serve "that run has a spend cap". No column or section names what a station costs, which stations start an agent run, or which key bounds the spend. `Agent max spend`, `Slice max spend` and `Agent runner` exist today (`plot-config.sh:157-168`), and draft PR #3698 adds `Slice max tokens`. Station 4 names `Worker bound` and `Correction budget` and none of the spend keys.
- The slices for `CLAUDE.md` test counts, the version line, `skills/plot/README.md:122-123` and the 29 config-key header entries serve the goal only indirectly. They are correct and cheap, but a second operator reads none of them on the way to a first run. They can stay, but they are not the Must Have part of the plan.

## 2. Factual claims on current main

- `README.md:25` "a person still lands it": true, `README.md:25`.
- `README.md:79`, `:114`, `:138` ("Why merging stays yours"), `:146`, `:156`, `:168` ("`CI: jenkins` has no connector yet"): true at the cited lines.
- `skills/plot/MANIFESTO.md:175-176`, `:180` ("no autonomous merger"), `:205` ("1.0.0-beta"), the correction-note format at `:37`: true.
- `skills/plot-merge-queue/SKILL.md:26`, `:84`; `skills/plot/intro-to-using-plot.md:179`; `docs/fleet-user-test.md:7`, `:19`, `:96-99`, `:278`: true.
- `CLAUDE.md:548` "`merge` has no endpoint", `:640` "(75 files)", `:681`, `:781`: true. The version is now 2.36.0 (`package.json:3`), not 2.35.1: moved, the claim still holds.
- `skills/plot/README.md:122-123`: true. `skills/plot/docs/quickstart.md` names no plugin and no `/plot-init`: true (0 matches).
- `fleet-settings-store.ts`: `Auto-dispatch` default false, `Parallel agents` 3, `Machine override` false, the three auto switches default off: true (lines 67-79 on main).
- `auto-writes.ts`: deliver, ticket and merge passes run with no switch and no `stopped()` check; dispatch, fixer and review check `stopped()`; the merge pass runs on every pass after review: true. The fixer has no key of its own: true.
- `merge-identity.ts:34-44`: only GitHub asks for `Merger app`; every other backend answers `host`: true.
- `Checks wait` 1800 in the worker loop and 3600 in fleetd: true, moved to `worker-loop.ts:2817` and `auto-merge.ts:386`.
- `plot-config.sh:240-242` "Recorded by /plot-board-setup; not yet read by the board.": true, but the text wraps across lines 241-242. The acceptance line `grep -n "not yet read by the board" skills/plot/scripts/plot-config.sh` returns nothing TODAY, so it passes before the slice runs and proves nothing.

## 3. Slices

- `docs/automation-spectrum-page`: one agent run, checkable done-when. Nothing like it exists (`docs/automation-spectrum.md` absent; no other page maps stations to switches). The contract test checks that each key exists and that defaults match `fleet-settings-store.ts`. It does not check the defaults read from `worker-loop.ts`, `auto-merge.ts` or `registryd-main.ts` (Checks wait, Correction budget, Main repair bound), which are the defaults the plan itself says readers disagree on.
- `docs/readme-describes-what-runs`: small, independent of other files, checkable by the greps.
- `docs/stale-self-description-corrections`: small; its wait `infra/root-entries-are-allow-listed` has PR #3637 open, so the plan's note "neither branch has a pull request" is stale.
- `docs/plot-config-lists-every-key`: small; wait `docs/config-comments-match-the-code` has PR #3634 open. The grep acceptance for the `CI` entry must change (see above).
- `docs/manifesto-names-the-merge-arm`: small, correctly last, gated on the two-maintainer go.

## 4. Open questions

- `[question-manifesto-go]` blocks the manifesto slice only, not approval. Recommendation: approve part 1; adopt part 2 too, because a second operator reads "human-paced" as a rule, and part 2 names the switch that makes it a default.
- `[question-readme-merging-section]` blocks the README slice's merging section. Recommendation: put that section under the same two-maintainer condition as the manifesto, because it changes the same promise in the same words. Move it into the manifesto slice.
- `[question-page-drift]` can stay open: keep the page by hand with the test in this sprint.
- `[question-multi-repo-line]`, `[question-fleet-user-test-retire]`, `[question-release-approval-identity]` can stay open into implementation.
- Missing question, blocking from this lens: does the page name what each station costs and which key caps it? Recommendation: yes, as a column (see change 1).

## 5. Overlaps with related plans

- `a-guide-leads-from-install-to-the-first-autonomous-run` (#3633) also edits `README.md` "Configuration" (adds a link), `skills/plot/docs/quickstart.md` (adds a last-line link and describes the plugin install) and `docs/review-status-rollout.md`. Both plans rewrite the quickstart's install section and both add a last line to it. One plan must own the quickstart install section; the other adds only its link. The guide also fixes `skills/plot/units/README.md:33` and `:96` (Node 24), which this plan lists as out of scope: consistent.
- The guide's step 7 tells the operator to switch on `Auto-dispatch`, and names no other switch. The automation page must be linked from that step, so the operator learns at that moment that deliver, the fixer, the merge arm and the release tick start with the supervisor and need no switch.
- `github-refuses-a-merge-into-a-red-main` (on main, slice #3695 open) adds a `plot/main` status that fleetd writes, and a ruleset change. Station 8 (person merges with `gh pr merge`) and station 9 must name `plot/main` once #3695 merges, and the README's new merging paragraph must not claim that a hand merge into a red main lands. Files: `docs/automation-spectrum.md`, `README.md`, `docs/review-status-rollout.md`.
- `the-default-runner-has-a-spend-cap` (#3698) adds `Slice max tokens`. The page's station 4 row and the `plot-config.sh` key slice must name it if #3698 merges first; the config-key slice must re-run its search as the plan already says.

## 6. Required changes, most important first

1. Add a cost column or section to the station table: for each station, whether it starts an agent run (stations 0, 2, 4, 5, 6, 7, 9, 11 and 12 do), on which command key, and which keys bound it (`Worker bound`, `Correction budget`, `Agent max spend`, `Slice max spend`, `Agent runner`, and `Slice max tokens` once #3698 merges). Without it the page does not answer "what will it cost", and the sprint goal names a spend cap.
2. Add a section "Where the fleet hands back to you": the events that end with a person (a `ESCALATE:` from the unblocker, an unfixed HIGH filed as a follow-up ticket, a fixer budget spent, an exhausted main-repair episode, a `PLOT-BLOCKED` marker, a release ready to approve), where each one shows (board tab, issue, `Notify command`), and what happens when `Notify command` is absent. State per row whether a person or the fleet acts when both could, in particular station 7: the fixer acts on a head a person pushed more than one hour ago.
3. Fix the acceptance line for the `CI` entry so it fails before the slice (search the joined text, or assert the new wording), resolve with #3633 which plan owns the quickstart install section, and extend the contract test to the defaults that live outside `fleet-settings-store.ts` (`Checks wait`, `Correction budget`, `Main repair bound`, `Worker bound`).
