# The default-label refusal names its own stop

> `--start` with a configured `Fleet label` refuses while a supervisor serving this checkout holds the default label `com.plot-pm.fleetd`, and the refusal tells the operator to run `--stop`, which acts on the configured label; the refusal instead names the command that unloads the default-label supervisor.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2644
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- The `start-default` refusal of `plot-old-label.mjs` prints `PLOT_FLEET_LABEL=<default label> /plot-fleet --stop` as the command that ends the supervisor, and no longer prints `/plot-fleet --stop, then /plot-fleet --start`.
- The `start` refusal, for the resolved label, keeps its text.
- The two stacked JSDoc blocks above `stubPlatform` in `test/reconcile/fleetctl.test.mjs` become one block.

<!-- Board impact: none on the plan format, the template, the helper scripts' names or the `docs/plans` layout. The board shows no refusal text. -->

## Motivation

The review on PR #2642 (issue #2644, run 2026-10-24) found one MEDIUM and two LOW. #2642 added the check that refuses `--start` when a supervisor serving this checkout is loaded under the default label while `Fleet label` resolves `$LABEL` elsewhere.

Verified on `origin/main` at `13bfe341f` on 2026-12-10:

- **MEDIUM holds, and the refusal sits in a different file.** `startRefusalText` (`packages/board/src/server/entry/old-label.ts:117`) keys on the reading kind only, so `start` and `start-default` print the same `this` text: "To restart it: /plot-fleet --stop, then /plot-fleet --start". `plot-fleetctl.sh:1127` asks the `start-default` verb with `LABEL` shadowed to the default, and the operator's `--stop` reads `$LABEL`, the configured label. `retire_old_label` (`plot-fleetctl.sh:632`) returns at once unless `$LABEL` is the default. The operator who follows the advice unloads nothing and gets the same refusal on the next `--start`.
- **A working command exists.** `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop` selects the label (`plot-fleetctl.sh:94-100`), and `--status` already prints that command for a supervisor serving this checkout (`:427`).
- **No test covers the advice.** `test/reconcile/fleetctl.test.mjs:3958` asserts the `THIS repository` line of the `start-default` refusal and nothing after it.
- **LOW, stacked JSDoc, holds.** `test/reconcile/fleetctl.test.mjs:2053-2090` documents `stubPlatform`, and a second `/** */` block at `:2091-2100` follows it with a second `@param opts.loaded`. Only the block nearest the function attaches.
- **LOW, the comment typo, no longer holds.** `grep 'this \\\*' skills/plot/scripts/plot-fleetctl.sh` finds nothing; the comment the review quoted is gone. The plan drops it.

## Design

### Approach

- **`[decision-own-text]` The `start-default` verb gets its own refusal text for `this`, in `startRefusalText`.** The text keeps the first line (`'<label>' is already loaded, serving THIS repository (<path>)`) and replaces the two advice lines with the command that unloads that label: `PLOT_FLEET_LABEL=<label> /plot-fleet --stop`, then `/plot-fleet --start`. The `label` argument already carries the default label, because the shell shadows `LABEL` before it asks. `another` and `unknown` never refuse for `start-default`, so the other kinds need no new text.
- **`[decision-start-unchanged]` The `start` text stays as it is.** For `start`, the loaded label is the resolved label, and `--stop` acts on it, so the advice is correct. The function takes the verb as an argument and branches on it; it is an arrow function, and its TSDoc states which verb prints which text.
- **`[decision-test-the-advice]` A test asserts the advice line and fails before the change.** The assertion names the command the refusal prints and checks that its `PLOT_FLEET_LABEL` value equals the label the bundle was asked about.
- **`[decision-jsdoc]` The two JSDoc blocks above `stubPlatform` merge into one.** The merged block keeps the summary, `@param box`, `@param opts.kernel`, `@returns` and one `@param opts.loaded` description, the `{ label, workdir }` form included.

### Open Questions

- [ ] `[question-systemd-wording]` On systemd the equivalent is `systemctl --user disable --now plot-fleetd`. The refusal can print the `PLOT_FLEET_LABEL` form only, which works on both platforms, or add the platform command. Recommendation: the `PLOT_FLEET_LABEL` form only, because the `platform` argument is already available and the script's own `--status` hint uses that form.

## Slices

### The default-label refusal

- `bug/the-default-label-refusal-names-its-own-stop` — `start-default` refuses with a command that unloads the default-label supervisor <!-- builds: startRefusalText in packages/board/src/server/entry/old-label.ts takes the verb and prints its own `this` text for start-default, the regenerated bundle skills/plot/scripts/board/plot-old-label.mjs comes from main's build, the merged JSDoc block above stubPlatform in test/reconcile/fleetctl.test.mjs --> <!-- tests: tests that fail before the change. test/reconcile/fleetctl.test.mjs: askOldLabel('this /repos/a', 'start-default', LABEL_ARGS) prints stderr matching PLOT_FLEET_LABEL=com.plot-pm.fleetd /plot-fleet --stop and not matching "/plot-fleet --stop, then /plot-fleet --start" (fails before: the text is the start text); the same call for 'start' keeps the old advice lines; an end-to-end --start with a configured Fleet label and a stubbed default-label supervisor serving this checkout refuses with a command whose PLOT_FLEET_LABEL value is the default label --> → TBD

## Notes

Created on 2026-12-10 from issue #2644. The sprint file is unchanged. The generated bundle is not part of the PR diff; `main` builds it after the merge.

**Proposed MoSCoW tier:** Should.
