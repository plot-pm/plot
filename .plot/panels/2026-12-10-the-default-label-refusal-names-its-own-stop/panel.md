# Panel round 1

- **Subject:** docs/plans/2026-12-10-the-default-label-refusal-names-its-own-stop.md (issue #2644, plan PR #4105)
- **Commitment:** `Position: proceed|amend|reject`
- **Reconcile:** `unanimous	amend	correctness,operator,factory-fit`

## Jurors

| Lens | Position | Evidence |
|------|----------|----------|
| correctness | amend | read: `git show origin/main:` of `old-label.ts`, `old-label-migration.ts`, `plot-fleetctl.sh`, `fleetctl.test.mjs`, `skills/plot-fleet/SKILL.md`, the plist template; ran no test |
| operator | amend | read: `git show` and `grep` against `origin/main`; ran no test, build or fleet command |
| factory-fit | amend | read: the same sources plus `gh pr list --search "Plan:" --state open` and open PRs touching the three files; ran no test |

All three positions rest on reading. No juror ran the fails-first test or the printed command.

## Agreement

All three jurors confirm the defect on `origin/main` at `f2cf27e5f`: `startRefusalText` (`old-label.ts:118`, the plan cites `:117`) keys on the reading kind only, and the `start-default` refusal tells the operator to run `--stop`, which acts on the configured label. All three found the same blocking error in the Approach: the plan prescribes `PLOT_FLEET_LABEL=<label> /plot-fleet --stop`, and an environment prefix does not apply to a slash command. The `--status` hint the plan cites as precedent (`plot-fleetctl.sh:427`) prints `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`. Factory-fit found no open PR or open plan touching `old-label.ts`, `plot-fleetctl.sh`, `fleetctl.test.mjs` or the `plot-fleet` skill.

## Disagreements

No juror disagrees on the position. The jurors differ on what else the plan omits, and each finding comes from one lens only:

- **Correctness alone:** on launchd, `--stop` boots out the default-label job but leaves its plist with `RunAtLoad` (`skills/plot/units/com.plot-pm.fleetd.plist:72`), so the job loads again at the next login and the next `--start` refuses again. The other two lenses did not examine what happens after the stop. Correctness does not require a fix, only that the plan names the limit or adds the removal step.
- **Operator alone:** the current advice does more than unload nothing. `--stop` under the configured label stops this checkout's dispatched agents, writes the stop marker and prints `supervisor was not loaded`, which reads as a normal stop. That sets the severity, and the Motivation does not say it.
- **Operator and correctness, not factory-fit:** `skills/plot-fleet/SKILL.md:177` tells the agent to repair a "this repository" refusal with `--restart` or `--stop` then `--start`. Both are wrong for `start-default`, so the slice must change the skill's table and carry a changeset.

## Shared blind spot

All three lenses read and none ran. The remaining unknown is the next step after the corrected command: whether `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop` followed by `--start` (with the configured label) proceeds, given the plist and the stop marker the stop writes for the default label. Two jurors list an end-to-end test of this as optional. The moderation makes it required (amendment 4), because without it the slice can ship a second piece of advice that does not work.

## Amendments

1. Replace the prescribed command with `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`, the form `--status` prints at `plot-fleetctl.sh:427`, in the Approach, the Changelog and the slice's test comment.
2. State in the Motivation that the current advice stops this checkout's dispatched agents, writes the stop marker and prints `supervisor was not loaded` while the default-label supervisor stays loaded.
3. Name the launchd limit: the plist with `RunAtLoad` stays after `--stop`. Add the unit-file removal to the advice, or record it as a known limit with a follow-up issue.
4. Make the end-to-end test required: run the printed command against the platform stub, assert that it unloads `com.plot-pm.fleetd`, and assert that the next `--start` with the configured label does not refuse `start-default`. Extend the existing test at `fleetctl.test.mjs:2758` rather than add a new setup.
5. Name the test at `fleetctl.test.mjs:3958` ("same text as start") for renaming and rewriting, and assert that the `start-default` text contains neither `--restart` nor `--stop, then`.
6. Add `skills/plot-fleet/SKILL.md:177` (the refusal repair table), the TSDoc at `old-label.ts:111-112` and the file-header doc to the slice's `builds:`, and add a changeset with a `plot-fleet` bump.
7. Close `[question-systemd-wording]` with its own recommendation (the `PLOT_FLEET_LABEL` form only). It does not block.
8. Correct the line citation `old-label.ts:117` to `:118`.
