# Factory-fit verdict

Position: amend

## (a) The defect, against origin/main

The defect holds on `origin/main` at `f2cf27e5f`. `startRefusalText` (`packages/board/src/server/entry/old-label.ts:118`, the plan says `:117`) switches on `reading.kind` only, and `run` at `:200` sends `start` and `start-default` to it alike. `plot-fleetctl.sh:1127` asks `start-default` with `LABEL=com.plot-pm.fleetd` shadowed, so the printed `/plot-fleet --stop` acts on the configured `$LABEL`. `retire_old_label` (`:631`) returns at once unless `$LABEL` is the default. The precedence at `:94-100` lets `PLOT_FLEET_LABEL` select the label. `fleetctl.test.mjs:3958` asserts only the `THIS repository` line. The two JSDoc blocks above `stubPlatform` sit at `:2053-2100`. The grep for the comment typo finds nothing, so the plan drops it correctly. The cited lines drift by at most one line since `13bfe341f`, and no commit since then touches the three files.

## (b) The Approach

Branching on the verb in `startRefusalText` fixes the advice and leaves the `start` text, so the eleven existing `serving THIS repository` assertions stay green. One defect remains in the command the plan prescribes: `PLOT_FLEET_LABEL=<label> /plot-fleet --stop` puts an environment prefix in front of a slash command. A shell cannot run it, and the precedent the plan cites does not use that form: `--status` at `plot-fleetctl.sh:427` prints `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`, and `skills/plot/units/README.md:76,86` use `PLOT_FLEET_LABEL=... skills/plot/scripts/plot-fleetctl.sh ...`. An unattended agent implements the plan literally and bakes that text into the new assertion, so the plan must name the shell form.

## (c) Slices and tests

One slice with one branch is the right size: one function, one test file and one JSDoc merge, all in a single PR. The ordering question does not arise. The unit test (`askOldLabel(..., 'start-default', LABEL_ARGS)`) fails before the change. The end-to-end test can use the existing `startAndReadLabel(..., { plotConfig: CONFIGURED_LABEL, defaultLoaded: { workdir: (root) => root }, expectRefusal: true })` harness at `fleetctl.test.mjs:2756`. CI runs `pnpm run build:board` before the contract tests (`ci.yml:245`), so the bundle that is not committed does not block CI. Two gaps:

- The existing test at `:3958` is titled `start-default refuses only this checkout, same text as start`. After the change that title is false. The plan does not name the test, so an agent can add a new test beside it and leave the false title.
- A local run of the end-to-end test reads the committed bundle `skills/plot/scripts/board/plot-old-label.mjs`. It fails until the agent runs `pnpm build:board`, and the agent must then restore the bundle before the push (`check-no-bundle-diff.sh`). CLAUDE.md states this. The brief does not need to repeat it, but the `tests:` comment can name the build step.

## Factory fit: open question and collisions

`[question-systemd-wording]` does not block. The recommendation (the `PLOT_FLEET_LABEL` form only) works on both platforms, because the default label maps to `plot-fleetd.service` (`units/README.md:143`). An agent can implement the recommendation without asking. Close the question in the plan before approval so that the brief does not carry an unchecked box.

No collision. None of the 11 open `Plan:` PRs names `old-label.ts`, `startRefusalText`, `start-default` or `stubPlatform`. No open PR changes `old-label.ts`, `plot-fleetctl.sh`, `fleetctl.test.mjs` or `skills/plot-fleet/SKILL.md`. The two plans on `origin/main` that name `start-default` (`2026-11-03-plot-fleetctl-stop-unloads-another-checkout`, `2026-11-21-shell-scripts-refuse-a-second-mode-and-name-the-fetch`) are both Released.

## Amendments

1. In `[decision-own-text]`, in the Changelog, and in the slice's `tests:` comment, change the printed command to the shell form that `--status` already prints: `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop` (or the `skills/plot/scripts/plot-fleetctl.sh` path, as `units/README.md` uses), then `/plot-fleet --start`. Change the test regex to match that form.
2. In the slice's `tests:` comment, name the existing test at `test/reconcile/fleetctl.test.mjs:3958`. Rewrite it, including its title `same text as start`, rather than adding a second test beside it.
3. Tick `[question-systemd-wording]` with the recommendation as the decision, or move the decision into the Approach.
4. Optional: in the end-to-end test, also run the printed command against the stub and assert that a second `--start` no longer refuses with `start-default`. This proves that the advice ends the refusal, which is the defect the issue reports.

## What I read and ran

- Read the plan `docs/plans/2026-12-10-the-default-label-refusal-names-its-own-stop.md`.
- `git show origin/main:` for `packages/board/src/server/entry/old-label.ts` (whole file), `skills/plot/scripts/plot-fleetctl.sh` (`:90-102`, `:420-432`, `:592-660`, `:1127`), `test/reconcile/fleetctl.test.mjs` (`:2045-2105`, `:2740-2800`, `:3925-3996`, `:4740-4755`), `skills/plot-fleet/SKILL.md` (grep), `skills/plot/units/README.md` (grep), `package.json`, `.github/workflows/ci.yml` (grep).
- `git log 13bfe341f..origin/main` on the three files: no commits.
- `git grep` over `docs/plans` and `docs/sprints` for `startRefusalText`, `start-default` and `#2644`.
- `gh pr list --search "Plan:" --state open`, then the file list of every open PR, filtered for the four files above. The `#4111` plan file has no matches.
- Ran no tests and edited no file except this verdict.
