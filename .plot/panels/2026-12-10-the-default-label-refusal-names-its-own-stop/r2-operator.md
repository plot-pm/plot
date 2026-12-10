# Operator juror, round 2

Position: amend

## (a) Defect

The plan states the defect truly against `origin/main` at `4f27712ec`. I ran the two existing tests the plan names (`node --test --test-name-pattern=... test/reconcile/fleetctl.test.mjs` in the worktree, 2 of 2 pass). The end-to-end test at `:2758` prints the refusal an operator reads today: `'com.plot-pm.fleetd' is already loaded, serving THIS repository (...)`, then `See it: /plot-fleet --status`, then `To restart it: /plot-fleet --stop, then /plot-fleet --start`. Both advice lines act on the configured label, which holds no job.

The citations hold on `origin/main`: `startRefusalText` at `old-label.ts:118` and its TSDoc at `:111-112`; `plot-fleetctl.sh:1127` (the shadowed `start-default` ask), `:632` (the early return in `retire_old_label`, defined at `:631`), `:575` (`unload_supervisor`, `bootout` only, no file removed), `:1450` (the stop marker, written only after a confirmed unload), `:1466` (`supervisor was not loaded`), `:1187` (`--start` removes both markers), `:427` (the `--status` hint form), `:94-100` and `:118-125`; `SKILL.md:44` and `:177`; the plist's `RunAtLoad` at `:72`; `fleetctl.test.mjs:2053`/`:2091` (two stacked blocks), `:2758` and `:3958`.

The operator-facing harm in the Motivation is now stated correctly. The old advice runs the agent-stop loop of the script's own `--stop` arm (`plot-fleetctl.sh:1352-1380`, through `plot-dispatch.sh --stop`), records the stopped agents, prints `supervisor was not loaded`, and exits 0 while the default-label supervisor keeps serving the queue. That is a failure that reads as success, and the plan says so.

## (b) Approach

The amended text fixes what the operator reads. The new `start-default` text drops both advice lines that act on the configured label, including the `See it: /plot-fleet --status` line, which under the configured label would report no supervisor and contradict the first line. It prints `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`, which selects the default label (`:94-100`) and maps to `plot-fleetd` on systemd (`:118-125`). On launchd it names `~/Library/LaunchAgents/<label>.plist`, the path `unit_target` gives, so the operator who follows the advice does not meet the same refusal after the next login. The `start` text stays, and its advice is correct for the resolved label. The design keeps the decision in the domain-side entry text (`startRefusalText`, an arrow function with factual TSDoc) and adds nothing to the shell; no layering rule is touched.

Two things the operator still meets, neither a new defect:

- The corrected stop also stops this checkout's dispatched agents, because the script's `--stop` arm runs the agent-stop loop before it unloads, under any label. That is correct for a stop of the supervisor that serves them, but the refusal does not say it, and the operator who read "stop the old supervisor" sees an agent-stop summary.
- `plot-fleetctl.sh` is a bare name and is not on `PATH` in a consumer checkout. A person who pastes it into a shell gets `command not found`. That failure reads as a failure, and the form matches the `--status` hint the script already prints, so I do not ask for a change here.

## (c) Slices and tests

One slice is the right size. The string tests fail before the change: today the `start-default` text contains `--stop, then` and no `PLOT_FLEET_LABEL`, so the rewritten test at `:3958` and the launchd/systemd assertions fail first, provided the run uses a rebuilt bundle, which the tests comment says.

The required end-to-end test cannot be built as the slice describes it. The slice says to extend the test at `:2758` and to run `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop` "against the platform stub". That test builds its stub through `startAndReadLabel`, which calls `stubPlatform` with `loaded: { label, workdir }` (`fleetctl.test.mjs:2666-2672`). That keyed stub is static: its `launchctl` answers `print` for the default label and exits 113 for every other subcommand (`:2122-2133`), so `bootout` changes nothing. The stop would poll `supervisor_loaded` for the whole `--wait` bound (30 s by default), print `supervisor did NOT unload`, and exit 1, and the follow-up `--start` would refuse `start-default` again. The stateful stub `stubUnload` (`:2178`) arms an unload on `bootout`, but it answers loaded for every label, so the first `--start` under the configured label would refuse through refusal 4 with the `start` text and never reach `start-default`. Neither existing stub expresses "loaded under the default label only, then unloaded after `bootout`". An agent building from the plan alone either writes that stub without being told to, against amendment 4's "rather than add a new setup", or ships a test that fails or waits 30 s. I read this; I did not run the stop against the stub.

## (d) Round-1 amendments

1. Applied. The Approach, the Changelog and the tests comment print `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`.
2. Applied, and corrected rather than copied. The Motivation names the agent stop and `supervisor was not loaded`, and does not repeat the stop-marker claim (see `[decision-no-stop-marker]`).
3. Applied as the removal step, not as a known limit.
4. Applied in intent, not in buildability: see (c). The test is required and named, but the stub it needs does not exist and the plan does not say to add one.
5. Applied. The test at `:3958` is named for renaming and rewriting, with both `doesNotMatch` assertions.
6. Applied. `SKILL.md:177`, the TSDoc at `old-label.ts:111-112`, the file-header doc and a `plot-fleet` patch changeset are in `builds:`.
7. Applied. `[question-systemd-wording]` is closed with the `PLOT_FLEET_LABEL` form only, and its rationale now cites the script form at `:427`.
8. Applied. The plan cites `old-label.ts:118`.

The decisions taken against a juror's view:

- `[decision-unit-file]`: right. Without the line, the advice is correct until the next login and then the same refusal returns, which an operator reads as the fix not working.
- `[decision-skill-table]`: right. The table row at `SKILL.md:177` is the text an agent reads to choose the repair, and today it repeats the defect.
- `[decision-advice-runs]`: right in substance. A string test cannot show that the printed command unloads the job. Its build gap is amendment 1 below.
- `[decision-no-stop-marker]`: right. My round-1 file said the wrong `--stop` writes the stop marker. On `origin/main` `touch "$(stop_marker)"` sits only in the confirmed-unload branch (`:1450`), and the `supervisor was not loaded` branch (`:1466`) writes none. The plan states the measured behaviour, and the moderation's amendment 2 was wrong on this point.

## (e) Remaining amendments

1. In the slice's tests comment, name the stub the end-to-end test needs: the keyed `stubPlatform` form (`loaded: { label: 'com.plot-pm.fleetd', workdir }`) must arm an unload on `bootout`, the way `stubUnload` does with its tick file, so that `print` for the default label answers 113 after the stop. Name it as an option on the existing stub (for example `unloadOnBootout: true`) used through `startAndReadLabel`, so the test still extends `:2758`. Run the stop with a short `--wait` so a regression fails fast instead of spending 30 s.
2. Non-blocking: add one line to the `start-default` text, before the stop command, stating that the stop also stops this checkout's dispatched agents.

## What I read and ran

Ran: `git fetch -q origin main`; `node --test --test-name-pattern='default-label supervisor serving this checkout refuses|start-default refuses only' test/reconcile/fleetctl.test.mjs` in the worktree (2 pass, refusal text printed as quoted in (a)).

Read via `git show origin/main:`: `packages/board/src/server/entry/old-label.ts` (header and `:100-140`); `skills/plot/scripts/plot-fleetctl.sh` (`:88-130`, `:415-435`, `:515-530`, `:565-690`, `:1100-1200`, `:1340-1480`); `test/reconcile/fleetctl.test.mjs` (`:2040-2235`, `:2640-2800`, `:3940-3980`); `skills/plot-fleet/SKILL.md` (`:40-48`, `:170-182`); `skills/plot/units/com.plot-pm.fleetd.plist` (`:60-80`). Did not run the printed stop against any stub, a build, or a fleet command.
