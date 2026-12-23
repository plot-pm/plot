# The default-label refusal names its own stop

> `--start` with a configured `Fleet label` refuses while a supervisor serving this checkout holds the default label `com.plot-pm.fleetd`, and the refusal tells the operator to run `--stop`, which acts on the configured label; the refusal instead names the command that unloads the default-label supervisor.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #2644
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Approved:** 2026-12-10, jwloka, plan-PR #4105 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/the-default-label-refusal-names-its-own-stop`
- **Delivered:** 2026-12-10
- **Released:** 2026-12-11, v2.46.0

## Changelog

- The `start-default` refusal of `plot-old-label.mjs` prints `PLOT_FLEET_LABEL=<default label> plot-fleetctl.sh --stop` as the command that ends the supervisor, on launchd also names the unit file `~/Library/LaunchAgents/<default label>.plist` to remove, and no longer prints `/plot-fleet --stop, then /plot-fleet --start`.
- The `/plot-fleet` skill's refusal table names that repair for a default-label supervisor serving this checkout.
- The `start` refusal, for the resolved label, keeps its text.
- The two stacked JSDoc blocks above `stubPlatform` in `test/reconcile/fleetctl.test.mjs` become one block.

<!-- Board impact: none on the plan format, the template, the helper scripts' names or the `docs/plans` layout. The board shows no refusal text. -->

## Motivation

The review on PR #2642 (issue #2644, run 2026-10-24) found one MEDIUM and two LOW. #2642 added the check that refuses `--start` when a supervisor serving this checkout is loaded under the default label while `Fleet label` resolves `$LABEL` elsewhere.

Verified on `origin/main` at `4f27712ec` on 2026-12-10:

- **MEDIUM holds, and the refusal sits in a different file.** `startRefusalText` (`packages/board/src/server/entry/old-label.ts:118`) keys on the reading kind only, so `start` and `start-default` print the same `this` text: "To restart it: /plot-fleet --stop, then /plot-fleet --start". `plot-fleetctl.sh:1127` asks the `start-default` verb with `LABEL` shadowed to the default, and the operator's `--stop` reads `$LABEL`, the configured label. `retire_old_label` (`plot-fleetctl.sh:631`) returns at once unless `$LABEL` is the default. The operator who follows the advice unloads nothing and gets the same refusal on the next `--start`.
- **The current advice reads as a normal stop.** `--stop` under the configured label first stops every dispatched agent of this checkout through `/plot-dispatch --stop` (`skills/plot-fleet/SKILL.md:44`), then finds no job under that label and prints `supervisor was not loaded` (`plot-fleetctl.sh:1466`). The default-label supervisor stays loaded and keeps serving the queue. The operator loses the running agents and sees a stop summary with no error.
- **On launchd, `--stop` leaves the unit file.** `unload_supervisor` (`plot-fleetctl.sh:575`) runs `launchctl bootout` and removes no file. The plist at `~/Library/LaunchAgents/com.plot-pm.fleetd.plist` sets `RunAtLoad` (`skills/plot/units/com.plot-pm.fleetd.plist:72`), so launchd loads the default-label job again at the next login, and the next `--start` refuses again. On systemd, `disable --now` survives a reboot.
- **The `/plot-fleet` skill gives the same wrong repair.** `skills/plot-fleet/SKILL.md:177` repairs a "this repository" refusal with `--restart` or `--stop`, then `--start`. Both act on the configured label, which is not loaded.
- **A working command exists.** `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop` selects the label (`plot-fleetctl.sh:94-100`), and `--status` already prints that command for a supervisor serving this checkout (`:427`). The next `--start` removes the stop marker before it loads (`:1187`).
- **No test covers the advice.** `test/reconcile/fleetctl.test.mjs:3958`, titled `start-default refuses only this checkout, same text as start`, asserts the `THIS repository` line of the `start-default` refusal and nothing after it. The end-to-end test at `:2758` asserts the same line only.
- **LOW, stacked JSDoc, holds.** `test/reconcile/fleetctl.test.mjs:2053-2090` documents `stubPlatform`, and a second `/** */` block at `:2091-2100` follows it with a second `@param opts.loaded`. Only the block nearest the function attaches.
- **LOW, the comment typo, no longer holds.** `grep 'this \\\*' skills/plot/scripts/plot-fleetctl.sh` finds nothing; the comment the review quoted is gone. The plan drops it.

## Design

### Approach

- **`[decision-own-text]` The `start-default` verb gets its own refusal text for `this`, in `startRefusalText`.** The text keeps the first line (`'<label>' is already loaded, serving THIS repository (<path>)`) and replaces the two advice lines with the command that unloads that label: `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`, the form `--status` prints at `plot-fleetctl.sh:427`, then `/plot-fleet --start`. One further line names the cost: the stop also stops the dispatched agents of this checkout, as `--stop` under any label does (`skills/plot-fleet/SKILL.md:44`). The text does not contain `--restart` or `--stop, then`. The `label` argument already carries the default label, because the shell shadows `LABEL` before it asks. `another` and `unknown` never refuse for `start-default`, so the other kinds need no new text.
- **`[decision-unit-file]` On launchd the advice also names the unit file to remove.** Where `platform` is `launchd`, the text adds a line between the stop and the start: remove `~/Library/LaunchAgents/<label>.plist`, because its `RunAtLoad` loads the job again at the next login. The text names the file and no delete command. On `systemd` and `none` the line is absent. The alternative, a known limit with a follow-up issue, leaves an operator who follows the advice with a refusal after the next login, so the plan does not take it.
- **`[decision-changeset]` The changeset names package `plot`.** Its `bumps:` block, after the description, holds `skills:` with `plot-fleet: patch`. Package names other than `plot` and `@plot-pm/board` fail `./scripts/check-changeset-packages.sh`.
- **`[decision-skill-table]` The `/plot-fleet` skill's refusal table changes in the same slice.** The row at `skills/plot-fleet/SKILL.md:177` names the default-label case and its repair, and a changeset bumps `plot-fleet` (patch); see `[decision-changeset]`. Correctness and operator found the row; factory-fit did not list it, and that view loses, because an agent reads the table to choose the repair and keeps the defect there otherwise.
- **`[decision-start-unchanged]` The `start` text stays as it is.** For `start`, the loaded label is the resolved label, and `--stop` acts on it, so the advice is correct. The function takes the verb as an argument and branches on it; it is an arrow function, and its TSDoc states which verb prints which text.
- **`[decision-test-the-advice]` A test asserts the advice line and fails before the change.** The assertion names the command the refusal prints and checks that its `PLOT_FLEET_LABEL` value equals the label the bundle was asked about. The test at `fleetctl.test.mjs:3958` gets a new title and asserts that the `start-default` text contains neither `--restart` nor `--stop, then`.
- **`[decision-advice-runs]` An end-to-end test runs the printed command.** It extends the test at `fleetctl.test.mjs:2758` and runs through `startAndReadLabel`. It runs `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop --wait 1` against the platform stub, asserts that the stub recorded `bootout gui/<uid>/com.plot-pm.fleetd`, then runs `--start` with the configured label and asserts that its output carries no `start-default` refusal and that `com.example.configured.plist` is filled. Exit 1 at the sandbox's guarded `launchctl bootstrap` is expected, so the test does not assert exit 0. A string test cannot show that the advice unloads the job, which is the defect, so the end-to-end test is required.
- **`[decision-stub-unload]` The label-keyed `stubPlatform` arm gets an `unloadOnBootout` option.** Measured by two jurors in round 2: the keyed arm answers `print` loaded for the default label on every call, exits 113 on every other subcommand and records nothing, so the printed `--stop` waits out its bound, prints `supervisor did NOT unload`, and the next `--start` refuses `start-default` again. With `unloadOnBootout`, a `bootout` or `disable` of the keyed label appends the call to a record file and writes a gone file, and `print` of that label then exits 113. The option is passed through `startAndReadLabel` and documented in the merged JSDoc block. `stubUnload` (`:2178`) answers loaded for every label, so the first `--start` refuses `start` and never reaches `start-default`; `holdOldLabelOnly` (`:3074`) hard-codes `com.plot-pm.registryd`; neither fits.
- **`[decision-no-stop-marker]` The Motivation does not claim that the wrong `--stop` writes the stop marker.** The operator juror said it does. On `origin/main` the stop marker is written only where the unload succeeds (`plot-fleetctl.sh:1450`); the `supervisor was not loaded` branch (`:1466`) writes none. The moderation's amendment 2 repeated the claim, and the plan states the measured behaviour instead.
- **`[decision-jsdoc]` The two JSDoc blocks above `stubPlatform` merge into one.** The merged block keeps the summary, `@param box`, `@param opts.kernel`, `@returns` and one `@param opts.loaded` description, the `{ label, workdir }` form included, and documents `opts.unloadOnBootout` from `[decision-stub-unload]`.

### Open Questions

- [x] `[question-systemd-wording]` On systemd the equivalent is `systemctl --user disable --now plot-fleetd`. The refusal can print the `PLOT_FLEET_LABEL` form only, which works on both platforms, or add the platform command. **Answer:** the `PLOT_FLEET_LABEL` form only. `unit_name` maps the default label to `plot-fleetd` (`plot-fleetctl.sh:118-125`), so the form selects the right unit on both platforms, and the script's own `--status` hint uses it. The launchd unit-file line of `[decision-unit-file]` is the one platform-specific addition.

## Slices

### The default-label refusal

- `bug/the-default-label-refusal-names-its-own-stop` — `start-default` refuses with a command that unloads the default-label supervisor <!-- builds: startRefusalText in packages/board/src/server/entry/old-label.ts takes the verb and prints its own `this` text for start-default (PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop, on launchd the unit file ~/Library/LaunchAgents/<label>.plist to remove, then /plot-fleet --start), its TSDoc at old-label.ts:111-112 and the file-header doc state which verb prints which text, the refusal-table row at skills/plot-fleet/SKILL.md:177 names the default-label repair, a changeset of package plot with plot-fleet: patch in its bumps block, the regenerated bundle skills/plot/scripts/board/plot-old-label.mjs comes from main's build, the merged JSDoc block above stubPlatform and its new unloadOnBootout option (record file and gone file) in test/reconcile/fleetctl.test.mjs, the optional cost line in the start-default text --> <!-- tests: tests that fail before the change; run pnpm build:board before a local run and restore the bundle before the push. test/reconcile/fleetctl.test.mjs: rename and rewrite the test at :3958 ("same text as start"): askOldLabel('this /repos/a', 'start-default', LABEL_ARGS) prints stderr matching PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop and containing neither --restart nor "--stop, then" (fails before: the text is the start text); with platform launchd the stderr names ~/Library/LaunchAgents/com.plot-pm.fleetd.plist, with systemd it does not; the same call for 'start' keeps the old advice lines; extend the end-to-end test at :2758: the refusal's PLOT_FLEET_LABEL value is the default label, running PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop --wait 1 against the stub with unloadOnBootout records bootout gui/<uid>/com.plot-pm.fleetd, and the next --start with the configured label prints no start-default refusal and fills com.example.configured.plist (exit 1 at the guarded bootstrap is expected) --> → TBD → #4121

## Notes

Created on 2026-12-10 from issue #2644. The sprint file is unchanged. The generated bundle is not part of the PR diff; `main` builds it after the merge.

**Proposed MoSCoW tier:** Should.

Amended 2026-12-10 from panel round 1 (8 amendments)

Amended 2026-12-10 from panel round 2 (5 amendments); approved without a third round by jwloka's decision.
