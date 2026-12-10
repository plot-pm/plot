# Operator juror

Position: amend

## (a) Defect stated truly

Yes, and the operator-facing harm is larger than the plan says. On `origin/main` (`f2cf27e5f`), `startRefusalText` (`packages/board/src/server/entry/old-label.ts:118`, one line off the plan's `:117`) returns one `this` text for `start` and `start-default`. `plot-fleetctl.sh:1127` asks `start-default` with `LABEL` shadowed to `com.plot-pm.fleetd`, and the operator's later `--stop` resolves `$LABEL` from `PLOT_FLEET_LABEL` or the `Fleet label` key (`:100`). `retire_old_label` (`:632`) returns at once for a non-default label. The LOW findings hold as stated: the stacked JSDoc at `fleetctl.test.mjs:2053-2100` exists, and the `this \*` comment typo is gone.

What the plan omits: the old advice does not merely "unload nothing". `--stop` under the configured label runs the agent-stop loop first (`skills/plot-fleet/SKILL.md:44`, `:237`), writes the stop marker, and then prints `supervisor was not loaded` (`plot-fleetctl.sh` stop arm, near `:1466`). The operator sees a normal stop summary, the default-label supervisor stays loaded and keeps serving the queue, and the next `--start` refuses again. That is a failure that reads as success, and it signals agents as a side effect. The Motivation should say this, because it sets the severity.

## (b) Approach fixes it without a new defect

Mostly, with one defect in the proposed text. `[decision-own-text]` prints `PLOT_FLEET_LABEL=<label> /plot-fleet --stop`. `/plot-fleet` is a slash command, not a shell command: a person cannot prefix an environment variable to it in Claude Code (the line no longer starts with `/` and becomes a prompt), and the skill runs `../plot/scripts/plot-fleetctl.sh --stop` with no instruction to forward `PLOT_FLEET_LABEL`. The plan's own justification in `[question-systemd-wording]` cites the `--status` hint, but that hint prints `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop` (`plot-fleetctl.sh:427`), the script form. The plan therefore quotes a form the script does not use. The script form is what an operator can paste into a shell, and it is what the selection at `:94-100` acts on.

The systemd recommendation is sound: `unit_name` maps `com.plot-pm.fleetd` to `plot-fleetd` (`:118-125`), so the `PLOT_FLEET_LABEL` form selects the right unit on both platforms. The `:332` caveat (a systemd unit name is not a label) does not bite here, because the default label is a label.

A second gap: `skills/plot-fleet/SKILL.md:177` tells the agent running `/plot-fleet` that a "this repository" refusal is repaired by `--restart`, or `--stop` then `--start`. For the `start-default` case both are wrong: `--restart` acts on the configured label, which is not loaded, and `--stop` is the defect. The plan says the board shows no refusal text, but the skill's repair table is what an agent reads to choose the repair, so the defect survives there after the fix.

Rollback: the change is text-only in a bundle and a test file; a revert restores the old text and loads or unloads nothing. No concern.

## (c) Slices and tests

One slice is right for the size. The tests fail first against the bundle text, provided the contract test runs against a rebuilt `plot-old-label.mjs` (CI builds before `test:contracts`; a local fails-first run needs `pnpm build:board`). Three gaps:

- The existing test is titled `start-default refuses only this checkout, same text as start` (`fleetctl.test.mjs:3958`). The plan does not say to rename it; left alone, its name asserts the defect.
- The end-to-end test already exists: `label: a default-label supervisor serving this checkout refuses --start under a configured label` (`:2758`, via `startAndReadLabel` with `defaultLoaded`). The slice should extend that test, not add a parallel one.
- No test asserts that the advice avoids `--restart` or the bare `--stop` line, and no test ties the printed command to the `--status` hint form. A regex on `/plot-fleet --stop` would pin the non-runnable form described in (b).

## (d) Amendments

1. Change the printed command to the script form the `--status` hint already prints: `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop`, then `/plot-fleet --start`. Update `[decision-own-text]`, the Changelog line, the summary blockquote and the slice's test regex to match. Correct the `[question-systemd-wording]` rationale, which attributes the `/plot-fleet` form to the `--status` hint.
2. Add to the Motivation that the old advice's `--stop` signals this checkout's dispatched agents, writes the stop marker, and prints `supervisor was not loaded` while the default-label supervisor stays loaded: a failure that reads as success.
3. Add a row, or extend the row at `skills/plot-fleet/SKILL.md:177`, for the default-label refusal under a configured `Fleet label`: name the `PLOT_FLEET_LABEL=com.plot-pm.fleetd` stop, and state that `--restart` does not apply. Add a changeset for `plot` with a `plot-fleet: patch` bump, description first.
4. In the slice's tests comment: rename the test at `fleetctl.test.mjs:3958`; extend the end-to-end test at `:2758` with the command assertion instead of adding a new one; assert that the `start-default` text contains neither `--restart` nor `/plot-fleet --stop, then`.
5. Optional: the new text names that the stop also stops this checkout's dispatched agents, so the operator is not surprised by the agent-stop summary.

## What I read and ran

Read: the plan; `origin/main:packages/board/src/server/entry/old-label.ts` (whole); `origin/main:skills/plot/scripts/plot-fleetctl.sh` lines 85-135, 320-340, 415-435, 590-680, 1100-1150 and the stop arm's output lines near 1440-1480; `origin/main:test/reconcile/fleetctl.test.mjs` lines 2050-2102, 2750-2790, 3925-3975; `origin/main:skills/plot-fleet/SKILL.md` refusal table, `--stop` section and the label rule.

Ran: `git show origin/main:<path>` with `sed`/`grep` over those files; `grep` for `start-default`, `PLOT_FLEET_LABEL`, the stop-arm messages and the old `this \*` comment. No test run, no build, no fleet or board command.
