# Correctness juror

Position: amend

## (a) Defect statement

The defect holds on `origin/main` at `f2cf27e5f`, which is newer than the plan's `13bfe341f`.

- `startRefusalText` (`packages/board/src/server/entry/old-label.ts:118`, not `:117`) switches on `reading.kind` only. `run` (`:200`) calls it for both `start` and `start-default`, so `this` prints "To restart it: /plot-fleet --stop, then /plot-fleet --start" for both verbs. Its TSDoc (`:111-112`) says so: "keyed by reading kind, same text for both verbs".
- `plot-fleetctl.sh:1127` asks `start-default` with `LABEL=com.plot-pm.fleetd UNIT_NAME=plot-fleetd` shadowed. A plain `--stop` resolves `$LABEL` from `PLOT_FLEET_LABEL` or the `Fleet label` key (`:98-99`), so it unloads the configured label. `retire_old_label` (`:632`) returns at once unless `$LABEL` is the default, and it only handles `com.plot-pm.registryd` in any case. The operator who follows the advice does not unload the default-label job. The claim is true.
- `labelAction` (`packages/domain/src/rules/old-label-migration.ts:91`) refuses `start-default` only on `this`, so the plan is right that `another` and `unknown` need no new text.
- The `--status` hint at `:427` prints `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`. That is the script's own form, not `/plot-fleet --stop`.
- `test/reconcile/fleetctl.test.mjs:3958-3965` asserts only the `THIS repository` line for `start-default`. True.
- The stacked JSDoc blocks sit at `:2053-2090` and `:2091-2100`. True.

## (b) Approach

The direction is right. Keying the text on the verb in the board entry keeps the domain rule unchanged and stays inside the layering rule: the text is presentation in the entry, and `labelAction` still decides the word. The function is already an arrow. The shell side needs no change because `label` already carries the default label.

The plan has three correctness gaps:

1. **The printed command mixes a shell environment prefix with a slash command.** The Approach and the Changelog print `PLOT_FLEET_LABEL=<label> /plot-fleet --stop`. The Motivation and the Open Question cite `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop` and say that `--status` "uses that form", but `--status` prints the `plot-fleetctl.sh` form (`:427`). A `VAR=x` prefix on a slash command is not a shell construct, so the operator cannot copy and run the advice. The plan must pick one form. The runnable form is `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop`, which matches `:427`. The test regex must then match that same string.
2. **`--stop` under the default label stops the fleet and does not retire it.** `unload_supervisor` runs `launchctl bootout` (`:577`), and `--stop` removes neither the plist at `~/Library/LaunchAgents/com.plot-pm.fleetd.plist` nor the systemd unit file. The template sets `RunAtLoad` (`skills/plot/units/com.plot-pm.fleetd.plist:72`), so at the next login launchd loads the default-label job again beside the configured one. That brings back the two-supervisor state #2642 guards against, and the next `--start` refuses again. On systemd, `disable --now` survives a reboot, so only launchd is affected. The plan does not have to fix this, but it must name it: either print "then remove `<unit file>`" in the advice, or record it as a known limit and a follow-up.
3. **`/plot-fleet --stop` first stops every dispatched agent of this checkout** (`skills/plot-fleet/SKILL.md:44`, step 5). For a default-label supervisor that serves this checkout, this is the expected cost and not a defect. Still, the refusal text must not suggest the stop is free. The current `start` text has the same property, so this is a note and not an amendment.

## (c) Slices and tests

- Unit test 1 (`start-default` + `this` matches the `PLOT_FLEET_LABEL=com.plot-pm.fleetd … --stop` text and not `/plot-fleet --stop, then /plot-fleet --start`) fails before the change. The current stderr holds the second string and lacks the first. It passes after.
- Unit test 2 (`start` keeps the old lines) is a regression guard. Its content duplicates `:3943-3946`, so it passes before and after, which is correct for a guard.
- The end-to-end test is feasible: the `CONFIGURED_LABEL` / `defaultLoaded` harness already exists at `:2652-2671` and `:2750-2790`. It fails before because the current text lacks `PLOT_FLEET_LABEL`.
- No test checks that the advice works, which is the defect itself ("unloads nothing"). Every planned test asserts a string. A test that runs the printed command against the `stubPlatform` stub and confirms that the stub was asked to `bootout` `com.plot-pm.fleetd` would prove the advice. Without it, a future change to `--stop`'s label resolution could make the text wrong again with all tests green.
- The tests run the generated bundle `skills/plot/scripts/board/plot-old-label.mjs`. The plan states that the bundle stays out of the diff, which follows the repo rule.

## (d) Amendments

1. Use one exact command in the Approach, the Changelog, the Open Question and the test regex. It must be runnable as printed: `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop`, the form `--status` prints at `plot-fleetctl.sh:427`. Correct the Open Question's claim that `--status` uses the `/plot-fleet` form.
2. Name what happens to the default-label unit file after the stop on launchd (`RunAtLoad`, the plist stays). Either add the removal step to the advice or record it as a known limit with a follow-up issue.
3. Add to the slice's `builds:` the update of `startRefusalText`'s TSDoc (`:111-112`, "same text for both verbs") and of the file-header doc, so the shipped comment states the new behaviour.
4. Add to the slice the `skills/plot-fleet/SKILL.md:177` refusal-table row, so it names the `start-default` advice. The plan also needs the changeset that the bundle change and the skill text change require.
5. Optional, recommended: add a test that the printed command, run against the platform stub, reaches `bootout` for `com.plot-pm.fleetd`. This tests the advice and not only its wording.
6. Correct the cited line `old-label.ts:117` to `:118`.

## What I read and ran

Read: the plan; `git show origin/main:` of `packages/board/src/server/entry/old-label.ts` (whole file), `packages/domain/src/rules/old-label-migration.ts` (the `labelAction` lines), `skills/plot/scripts/plot-fleetctl.sh` (`:85-118`, `:415-435`, `:512-527`, `:575-624`, `:625-660`, `:1095`, `:1100-1150`, `:1440-1480`), `test/reconcile/fleetctl.test.mjs` (`:2050-2105`, `:2652-2671`, `:2750-2790`, `:3920-3966`), `skills/plot-fleet/SKILL.md` (the stop and refusal lines); grep for `RunAtLoad` in `skills/plot/units/`.

Ran: `git rev-parse origin/main`, `git show`, `grep` and `sed`. No tests ran, because the bundle in the worktree is not rebuilt and the review is about the plan.
