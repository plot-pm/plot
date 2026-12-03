# The fleet controls say who changed them

> Every write of the fleet controls keeps the switches it does not change and appends a timestamped line naming the writer and the old and new values, and `plot-fleetctl.sh --start` and `--status` print the controls in force.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3838
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Started:** 2026-12-02, Jan Wloka, `bug/a-cap-raise-keeps-the-fleet-switches`
- **Started:** 2026-12-02, Jan Wloka, `bug/fleetctl-prints-the-fleet-controls`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- Raising the parallel-agents cap from `plot-dispatch.sh` no longer drops the Auto-review, Auto-verify, Auto-design and machine-override switches from `.plot/state/fleet-controls.json`.
- Every write of the fleet controls appends one line to `.plot/state/fleet-controls.jsonl`: the time, the writer (board, dispatch, or another named source), and the old and new values.
- `plot-fleetctl.sh --start` and `--status` print the fleet controls in force, so an operator sees before work starts whether the supervisor dispatches, reviews or verifies on its own.

<!-- Board impact: none in the plan format; the board's POST /api/fleet-controls appends the log line. -->

## Motivation

Issue #3838, verified on `origin/main` on 2026-12-02. The operator switched Auto-dispatch, Auto-review and Auto-verify off, stopped the board and fleetd overnight, started both, and read all three back as `true`. What wrote them is not recoverable, and the code shows why:

- **Two writers, one of them lossy.** The board's `POST /api/fleet-controls` merges a partial body onto the current file and writes all six fields (`packages/board/src/server/fleet-settings.ts:98-128`, `packages/fleet/src/shared/fleet-settings-store.ts:272-287`). `plot-dispatch.sh`'s cap raise writes only `{"autoDispatch":…,"parallelAgents":…}` (`skills/plot/scripts/plot-dispatch.sh:2927-2943`), so it removes the four other switches, and each reads its `## Plot Config` key from then on (`fleet-settings-store.ts:186-201`, `readSwitch` at `:212-223`). A switch a person set off becomes whatever the config says, with no write that names it.
- **No write is logged.** Neither writer records the old value, the new value, the time or the source. `writeFleetSettings` replaces the file through `rename`, which also resets its mtime.
- **The start and status output omit the controls.** `skills/plot/scripts/plot-fleetctl.sh` prints the supervisor and the agents and names no control (no `autoDispatch`, `Auto-dispatch` or `fleet-controls` in the file), so an operator who starts a fleet to start no work cannot see that it will dispatch.
- The `true` values in the issue's file carry all six keys, the shape only `writeFleetSettings` writes. The board's client posts only on a click (`packages/board/src/app/components/FleetControls.tsx:95-106`, `:146-155`). So the trigger stays unexplained; the log is what makes the next occurrence explainable.

## Design

### Approach

- **One writer function, and the shell uses it.** The cap raise in `plot-dispatch.sh` calls a bundle that merges `parallelAgents` onto the current settings through `writeFleetSettings`, as the board's POST does, so no writer drops a field. The shell's own `printf` writer goes away, which also lowers the shipped shell line count.
- **The write logs itself.** `writeFleetSettings` takes a `source` and, after the rename, appends one JSON line to `.plot/state/fleet-controls.jsonl` beside the file: `{at, source, before, after}`, where `before` is the file's content as read (or `null` for no file). A failed log append does not fail the write and prints one warning, because the control write is the person's act. The board passes `board`, the dispatch bundle `dispatch`.
- **The controls are printed where a fleet starts.** `plot-fleetctl.sh --start` and `--status` print one line, for example `controls: auto-dispatch off, auto-review on (config), auto-verify off, auto-design off, cap 3`, read through `readFleetSettings`, naming `(config)` for a switch the file does not hold. `--start` prints it before the supervisor loads.

### Open Questions

- [ ] `[question-fleetd-log-timestamps]` Does `fleetd.log` get a timestamp on every line (suggestion 3 of #3838)? Recommended: not in this plan. It touches every log writer in fleetd; file it as its own issue. The controls log carries its own times.
- [ ] `[question-two-roots]` Does the board read the same `fleet-controls.json` as fleetd when the two start from different checkouts? `fleetSettingsPath` resolves under `repoRoot` (`fleet-settings-store.ts:126-128`), not the common git dir, unlike `refused-slices.tsv`. Recommended: name the resolved path in the `controls:` line, so a split shows on the first `--status`; move the file only if that shows a split.
- [ ] `[question-log-size]` Does the log need a cap? Recommended: no; a control write is a person's click or a cap raise, at most a few lines a day.

## Slices

### Writer

- `bug/a-cap-raise-keeps-the-fleet-switches` — the dispatch cap raise merges onto the current settings through `writeFleetSettings`, and every write appends `{at, source, before, after}` to `.plot/state/fleet-controls.jsonl` <!-- builds: the fleet-controls write log and the dispatch cap-raise bundle --> <!-- tests: a test that fails before the fix: a file with autoReview false and autoVerify false keeps both after a dispatch cap raise; every write through the board POST and the cap raise appends one line with its source and both values; a failed append leaves the write in place and warns --> → #3845

### Status

- `bug/fleetctl-prints-the-fleet-controls` — `plot-fleetctl.sh --start` and `--status` print the controls in force, naming a switch read from config and the file's path <!-- builds: the controls line of plot-fleetctl status --> <!-- tests: contract tests: --status with a file holding autoDispatch true prints auto-dispatch on; with no file prints each switch as (config); --start prints the line before the supervisor loads --> → #3850

## Notes

Created on 2026-12-02 from the issue sweep of 2026-12-02, for the sprint plot-builds-axsy.
