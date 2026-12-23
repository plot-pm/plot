Position: amend

## Findings

1. **One code citation moved; the others hold.** `packages/board/src/server/entry/deliver.ts:585` is now inside the delivery's `commitAndPush` argument list. The "nothing to commit" message is at `:589`, and the delivery's tracker call (`plot-issue-status.sh`) is at `:614`. `docs/domain/model/cites.tsv` row 7 already names `:614`. These citations still match: `release-finish.ts:423` (`bookedFiles`), `:461-464` (the `already-released` return), `:488` (`tellTrackerAbout`), `transitions/sprint.ts:236-240` (`state-unchanged` at `:238`), and `workflows/release-finish.ts:260-265`. `bash docs/domain/model/cite.sh` reports `deliver.ts:1079` as MOVED: the per-plan release reaches `tellTrackerAbout` at `deliver.ts:1150` now. No CI job runs `cite.sh` (`git grep cite.sh -- .github scripts` finds nothing), so the slice that moves `release-finish.ts:461` and `:488` must update `cites.tsv` rows 42 and 43 by hand.

2. **The formal-model dependency is closed on this tree.** `docs/domain/model/` exists on `main` (`CrashRerun.tla`, `README.md`, `cfg.tsv`). README findings 7, 8 and 9 are at `README.md:75-77`, and the hold sentence is at `:223`. `docs/plans/2026-12-19-adopt-formal-models.md:55` holds `[decision-split-crash-and-hold]` and moves these findings to this plan. `[question-formal-model-dependency]` can be ticked: cite `docs/domain/model/README.md` findings 7-9 and the `rerun-today-release-finish` rows in `cfg.tsv:33-34`.

3. **The plan names one caller, and the changed code has two.** `finishTail` (`release-finish.ts:322`) serves `finishReleaseVersion` (`plot-ask.mjs release-finish`, and `POST /api/release-finish` through `release-finish-route.ts`) and `finishReleaseOfPr`. `finishRelease` calls `finishReleaseOfPr`, and the passkey `release-approve` calls `finishRelease` (`passkey.ts:454`). The fix therefore also changes what the passkey button does after a merge whose earlier finish crashed. Kept behaviour and the Changelog name only `release-finish`.

4. **The 3.3.0 record is the plan's missing discriminator, and Kept behaviour omits it.** `recordedOutcome` (`release-finish.ts:132`) writes `.plot/state/release-finish/<vN.N.N>.json` after `finishTail` returns, so it writes after the tracker step. A crash between the push and the tracker step leaves no `booked` record for that version on that machine. A record that reads `booked` proves that the tracker step ran. This answers part of `[question-release-finish-rerun-scope]` and `[question-tracker-double-tell]`. The limit: the record is per machine (`stateHomeFor`), so a rerun from another clone finds no record. `ReleaseFinishOutcomeSchema` (`entities/release-finish-record.ts:54`) is the closed list `booked | refused | already-released`. The board reads it in `packages/board/src/app/lib/release-finish.ts` and `contract/schema.ts`, and `skills/plot-release/SKILL.md:466` documents it. A new outcome word changes the schema, the board's Release view and the skill. `finishExitCode` (`:114`) gives exit 0 for `already-released`.

5. **The per-plan repair exists and the skill sends no one to it for this case.** `plot-deliver.mjs --release <version> <slug>` accepts a `released` plan (`deliver.ts:1038-1040`), writes nothing when the record is already there (`:942-943`), and reaches `tellTrackerAbout` (`:1150`). `skills/plot-release/SKILL.md:459-464` routes only a plan "still sitting at `State: Delivered`" to it. After a crash the plan reads Released, so the skill gives the person no route. README finding 8 says the same. A two-line skill edit closes the gap for a person today. The code change closes it for a person who only runs the finish again.

6. **The tracker step is idempotent for the status write, and not proved idempotent for the comment.** `plot-issue-status.sh` answers `already` for an issue in the target status (`rules/issue-status.ts:277`, `noTransitionOutcome`). `plot-plan-state.sh` writes "one marked comment" (`skills/plot/scripts/README.md:20`). `tracker-github.ts:89` states that an empty marker posts a new comment and edits none. The plan must say which marker `--phase released` passes, or a double tell posts a second comment on each issue.

7. **The docs slice is half done on `main`.** CLAUDE.md:286 already names the Bitbucket head limit beside the merge command: "Bitbucket's merge endpoint takes no head precondition, so its arm re-reads the head immediately before merging and refuses `head-moved`" (added in `e63977418`, #2067). The hold is described in one place, CLAUDE.md:288 ("A person's hold of a PR"), and `AGENTS.md:288` mirrors it through `./scripts/check-agents-md.sh --write`. The promise sentence exists only in `docs/domain/model/README.md:223`. So slice 2 is one sentence in CLAUDE.md:288 plus the regenerated `AGENTS.md`, and the Bitbucket half is already shipped.

8. **The hold race has an owner elsewhere.** `adopt-formal-models` keeps `[question-host-side-hold]` (`docs/plans/2026-12-19-adopt-formal-models.md:73`): only a host-enforced hold closes finding 7. `[question-hold-race-scope]` can be answered by naming that open point as the owner.

9. **A naive implementation passes a weak test.** If the rerun calls `tellTrackerAbout(tmpwt, tag, [], …)`, the sibling read runs, the config read runs, and the summary line prints `closed=0 left-open=0`, while no tracker write reaches a plan. A test that asserts "the tracker step ran" or "a `summary: issues` line is printed" passes. The test must assert that `plot-issue-status.sh` and `plot-plan-state.sh --phase released --version <tag>` receive the file of each plan whose `Released:` record names the tag. Two harnesses exist: `packages/board/test/unit/release-tracker-unreadable.test.ts` (a fake `Scripts` port) and `test/reconcile/release-tells-the-tracker.test.ts` (a stubbed `plot-issue-status.sh`). Use the second for a run twice with a failure injected after the push.

10. **No duplicate deliverable.** `skills/plot/scripts/plot-deliverable-search.sh` was not needed past `git grep`: the only callers of `tellTrackerAbout` are `release-finish.ts:488` and `deliver.ts:1150`. `docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md` changes the stale-checkout decision of `release-finish` (`:38`, `:84`, #4408) and not the rerun path. The fix adds no `commitAndPush` caller, so `test/reconcile/booking-callers.test.ts:50` stays unchanged.

11. **The Status block and the metadata disagree.** Status says `Rounds: 2`; the `CHALLENGE-THE-PLAN-METADATA` block says `"round": 1`.

12. **PR review findings.** F1 (panel directory name): fixed. The files sit in `.plot/panels/2026-12-19-a-rerun-finishes-what-a-crash-left/`, and no undated directory remains. F2 (`Cost:` form): still applies. `shape-r1-panel.md` still reads `Cost: 45 s, tokens 57049 (shape juror); other jurors 57218-77664 each`. The fix is in the panel file, not in the plan. F3: drop stands. The plan cites `state-unchanged` at `sprint.ts:238` correctly.

13. **Open-point answers that the estate gives.**
    - `[question-release-finish-rerun-plans]`: tell each scope plan whose `Released:` record names this tag and that the tag's scope includes. Keep the outcome word `already-released`, so the schema, the board and the exit code do not change. Add the tracker lines and the `summary: issues` line to its output.
    - `[question-release-finish-rerun-scope]`: run the tracker step only where this machine has no `booked` record for the version (finding 4). Declare that check as a prefilter: a wrong answer costs only idempotent tracker calls. From another clone the step runs, and the status write answers `already`.
    - `[question-tracker-double-tell]`: the status write is idempotent (finding 6). The plan must name the comment's marker.
    - `[question-rerun-failure-behaviour]`: keep `tellTrackerAbout`'s contract (`release-tracker.ts:47-50`): a `tracker: failed` line, and an exit code that no tracker outcome changes.
    - `[question-rerun-tests]`: see finding 9.
    - `[question-docs-slice-target]`: CLAUDE.md:288 and the regenerated `AGENTS.md`; drop the Bitbucket half (finding 7).
    - `[question-formal-model-dependency]`: closed (finding 2).
    - `[question-existing-per-plan-repair]`: keep the code fix, because one rerun replaces one call per plan. Also fix `skills/plot-release/SKILL.md:459-464` in slice 1 (finding 5).
    - `[question-hold-race-scope]`: out of scope; `adopt-formal-models` `[question-host-side-hold]` owns it.

## Amendments

- Replace `deliver.ts:585` in `[decision-rerun-continues]` with `deliver.ts:614` (the delivery's tracker call after a push with nothing to commit, `:589`).
- Name `release-approve` (`passkey.ts:454` → `finishRelease` → `finishTail`) beside `release-finish` in the summary, the Changelog and slice 1.
- Add to Kept behaviour: the outcome stays `already-released` with exit 0 (`finishExitCode`, `release-finish.ts:114`); `ReleaseFinishOutcomeSchema` (`entities/release-finish-record.ts:54`) and the record `.plot/state/release-finish/v<version>.json` do not change; a tracker failure never changes the exit code (`release-tracker.ts:47-50`); `plot-deliver.mjs --release` on a Released plan still reaches its tracker step (`deliver.ts:1038-1040`, `:1150`).
- State which plans the rerun tells: the scope plans whose `Released:` record names the tag. State the prefilter: no `booked` record for the version on this machine.
- Name the marker that `plot-plan-state.sh --phase released` passes, or state that a double tell posts a second comment.
- Add a `tests:` annotation to slice 1: a finish run twice with a failure after the push, in `test/reconcile/release-tells-the-tracker.test.ts`, which asserts that the tracker stub receives each released plan's file and `--version <tag>`; and a second run with a `booked` record, which asserts no tracker call.
- Add to slice 1: update `skills/plot-release/SKILL.md:459-464` so a Released plan that was never told goes to `plot-deliver.mjs --release`, and update `docs/domain/model/cites.tsv` rows 42-43 (and row 50 to `deliver.ts:1150`).
- Rewrite slice 2 as one sentence in CLAUDE.md:288 plus `./scripts/check-agents-md.sh --write`, and drop the Bitbucket half, which CLAUDE.md:286 already states.
- Tick `[question-formal-model-dependency]` and `[question-hold-race-scope]` with the answers in finding 13.
- Make `Rounds:` and the metadata `round` agree.
- In `.plot/panels/2026-12-19-a-rerun-finishes-what-a-crash-left/shape-r1-panel.md`, write `Cost: 45 s, 57049 tokens` and move the other jurors' counts to a separate line (review F2).

## What I looked at

- The plan; `.plot/panels/2026-12-19-a-rerun-finishes-what-a-crash-left/` (all seven files); `review-4322.md`.
- `packages/board/src/server/entry/release-finish.ts` (whole file), `release-tracker.ts` (whole file), `deliver.ts:570-600`, `:935-960`, `:1030-1165`.
- `packages/domain/src/workflows/release-finish.ts:245-280`, `transitions/sprint.ts:230-242`, `entities/release-finish-record.ts`, `rules/issue-status.ts:277`, `adapters/tracker/tracker-github.ts:89`.
- `packages/board/src/server/passkey.ts:454`, `release-finish-route.ts`, `index.ts:342-345`.
- `docs/domain/model/README.md`, `cfg.tsv`, `cites.tsv`; `bash docs/domain/model/cite.sh`.
- `docs/plans/2026-12-19-adopt-formal-models.md`, `docs/plans/2026-12-21-every-booking-decides-on-the-booked-plan.md`.
- `skills/plot-release/SKILL.md:50`, `:449-470`; `skills/plot/scripts/README.md:19-20`, `:35`; CLAUDE.md:286, `:288`; AGENTS.md:288.
- `git grep` for `tellTrackerAbout`, `already-released`, `cite.sh`, the hold sentence; `git log -S` for the Bitbucket sentence; `test/reconcile/booking-callers.test.ts:50`.
