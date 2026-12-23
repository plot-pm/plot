# Correctness juror, round 2

Position: amend

## (a) Defect

The defect holds on `origin/main` at `4f27712ec`, the commit the plan names. I ran the shipped bundle: the worktree's `skills/plot/scripts/board/plot-old-label.mjs` and `old-label.ts` do not differ from `origin/main`, and `printf 'this /repos/a\n' | node skills/plot/scripts/board/plot-old-label.mjs start-default com.plot-pm.fleetd launchd x /repos/a` prints `refuse` and the text ending `To restart it: /plot-fleet --stop, then /plot-fleet --start`.

Every citation I checked against `git show origin/main:` is true:

- `old-label.ts:118` is `startRefusalText`; `:111-112` is its TSDoc ("same text for both verbs"); `:200` calls it for both `start` and `start-default`.
- `plot-fleetctl.sh:94-100` resolves `$LABEL` from `PLOT_FLEET_LABEL` first; `:118-125` maps the default label to `plot-fleetd`; `:427` prints `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`; `:575` is `unload_supervisor`, which runs `launchctl bootout` and removes no file; `:632` returns at once unless `$LABEL` is the default; `:1127` asks `start-default` with `LABEL` shadowed; `:1187` removes the start and stop markers; `:1450` is the only `touch` of the stop marker; `:1466` prints `supervisor was not loaded`.
- `skills/plot-fleet/SKILL.md:44` (`--stop` stops agents first) and `:177` (the refusal-table row) say what the plan says.
- `skills/plot/units/com.plot-pm.fleetd.plist:72` is `RunAtLoad`.
- `test/reconcile/fleetctl.test.mjs:2758` is the end-to-end test, `:3958` is the "same text as start" test, `:2053-2090` and `:2091-2100` are the two stacked JSDoc blocks.
- The markers are per checkout (`:512`, `:518`), not per label, so the `--start` under the configured label removes a stop marker the default-label `--stop` wrote.

## (b) Approach

The design fixes the defect. `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop` resolves `$LABEL` to the default label, `old_label_refuses stop` proceeds on `this`, and `unload_supervisor` boots out the default-label job. The `label` argument the bundle receives for `start-default` is already the default label (`old_label_action` passes `"$LABEL"` inside the shadowed call at `:605`), and `platform` is already in `LabelArgs`, so the launchd line needs no new shell argument. The launchd unit-file path `~/Library/LaunchAgents/<label>.plist` is the path `--start` fills (`:1192`). `disable --now` on systemd survives a reboot, so the launchd-only line is right.

Layering holds. The domain rule `labelAction` is unchanged and still decides the word; the text is CLI presentation in the entry, where the other refusal texts already live. The function is already an arrow, and the plan asks for a factual TSDoc and file-header update. No new process call, no port change.

The plan names the changeset as "a `plot-fleet` patch bump". The changeset's package must be `plot` (or `@plot-pm/board`), with `plot-fleet: patch` in the `bumps:` block after the description. This is a precision note, not a defect: the gate refuses a wrong package name.

## (c) Slices and tests

One slice is the right size and order. The unit tests fail before and pass after: before the change the `start-default` stderr is the `start` text, so a match on `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop` fails, the "neither `--restart` nor `--stop, then`" check fails on `--stop, then`, and the launchd plist line is absent. The systemd "does not name the plist" case and the `start` regression case pass before and after, which is right for guards.

The end-to-end extension cannot pass as the plan words it. The test at `:2758` builds its stub through `startAndReadLabel`, which passes `loaded: { label: 'com.plot-pm.fleetd', workdir }` to `stubPlatform`. That keyed arm is static: every subcommand other than `print` exits 113, and `print` for the default label answers loaded forever. I reproduced the arm in a scratch directory: `launchctl bootout gui/501/com.plot-pm.fleetd` exits 113 and the next `print` still exits 0. So the printed `--stop` against "the platform stub" polls until `--wait` (30 s by default) and reports `supervisor did NOT unload`, and the next `--start` refuses `start-default` again. The stub also records no calls, so "asserts that the stub received the unload" has nothing to read. Neither other stub fits: `stubUnload` (`:2178`) is stateful but answers loaded for every label, so the first `--start` refuses under the configured label's `start` verb and never reaches `start-default`; `holdOldLabelOnly` (`:3071-3102`) is keyed, stateful and records calls, but hard-codes `com.plot-pm.registryd`. An agent that builds the slice from the plan alone meets a test that cannot go green and has no named way to fix it.

The second `--start` in that test exits 1 at the `launchctl bootstrap` the sandbox guard refuses (the existing `startAndReadLabel` cases rely on this). The assertion must therefore be that the output carries no `start-default` refusal and fills `com.example.configured.plist`, not that the exit code is 0. The plan's wording "does not refuse `start-default`" allows this reading but does not state it.

## (d) Round-1 amendments

1. Applied correctly. The Approach, the Changelog and the slice comment print `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`.
2. Applied, and corrected rather than copied. The Motivation states the agent stop and `supervisor was not loaded`, and `[decision-no-stop-marker]` drops the stop-marker claim. That decision is right: the not-loaded branch at `:1466` writes no marker, and `:1450` is the only write.
3. Applied by adding the removal to the advice (`[decision-unit-file]`). Correct: the path matches `:1192`, the reason matches `:72`, and the line is launchd-only.
4. Applied in intent, but not buildable as written; see (c) and remaining amendment 1.
5. Applied correctly: the test at `:3958` gets a new title and the two negative checks.
6. Applied: the skill row, the TSDoc at `:111-112`, the file header and the changeset are in `builds:`.
7. Applied: `[question-systemd-wording]` is closed with the `PLOT_FLEET_LABEL` form, citing `:118-125`.
8. Applied: the plan cites `:118`.

The decision bullets:

- `[decision-unit-file]`: correct on the code; the known-limit alternative would leave a refusal after the next login.
- `[decision-skill-table]`: correct; `:177` gives the wrong repair today and an agent reads it to choose one.
- `[decision-advice-runs]`: correct in purpose, because only a run shows that the advice unloads the job. Its test needs the stub named in remaining amendment 1.
- `[decision-no-stop-marker]`: correct, verified at `:1450` and `:1466`.

## (e) Remaining amendments

1. Name the stub the end-to-end test needs and the bound it runs under. The static keyed `stubPlatform` arm never unloads and records no call. Either give `stubPlatform`'s keyed arm a `gone` file and a call log (a `bootout` or `disable` of the keyed label creates the file, and `print` then exits 113), or generalise `holdOldLabelOnly` to take the label. Run the printed `--stop` with `--wait 1` or a stub that unloads on the first `bootout`, and assert on the recorded `bootout gui/<uid>/com.plot-pm.fleetd`.
2. State the second `--start`'s assertion: no `start-default` refusal in the output and a filled `com.example.configured.plist`, with exit 1 at the guarded `bootstrap` expected.

## Evidence

Ran: the shipped `plot-old-label.mjs` with `start-default` on a `this` reading (prints the `start` text); a scratch copy of `stubPlatform`'s keyed `launchctl` arm (`bootout` exits 113, `print` still answers loaded); `git diff --stat origin/main` on the bundle and `old-label.ts` (no difference). Read: `git show origin/main:` of `old-label.ts`, `plot-fleetctl.sh`, `skills/plot-fleet/SKILL.md`, the plist template and `test/reconcile/fleetctl.test.mjs` (`:2053-2230`, `:2640-2800`, `:3071-3150`, `:3925-3970`). Ran no contract test.
