# Factory-fit juror, round 2

Position: amend

Lens: factory-fit — can an unattended agent build each slice from the plan alone; sizing, order, blocking questions, collisions with open plan PRs.

## (a) Defect

The defect holds on `origin/main` at `4f27712ec`, the commit the plan names. I ran `node --test --test-name-pattern=...` over the two existing tests in `test/reconcile/fleetctl.test.mjs` (the end-to-end test at `:2758` and the bundle test at `:3958`); both pass, and the end-to-end run prints `To restart it: /plot-fleet --stop, then /plot-fleet --start` for a `start-default` refusal, which is the wrong advice the plan describes.

The citations are true, read with `git show origin/main:`: `startRefusalText` at `old-label.ts:118` and its TSDoc at `:111-112`; `plot-fleetctl.sh:94-100` (precedence), `:118-125` (`unit_name`), `:427` (the `--status` hint), `:575` (`unload_supervisor`), `:1127` (`start-default` with `LABEL` shadowed), `:1187` (both markers removed), `:1450` (stop marker written only after a confirmed unload) and `:1466` (`supervisor was not loaded`); `skills/plot-fleet/SKILL.md:44` and `:177`; the plist's `RunAtLoad` at `:72`; `stubPlatform`'s two JSDoc blocks at `fleetctl.test.mjs:2053-2100`.

One citation drifts by a line: `retire_old_label` sits at `:631`, the plan says `:632`. That function migrates the old label `com.plot-pm.registryd`, so it does not bear on why the configured-label `--stop` unloads nothing; the sentence is true and does not carry the argument. It does not need a change.

## (b) Approach

Branching `startRefusalText` on the verb fixes the advice and keeps the `start` text, so the existing `start` assertions at `:3942-3957` stay green. The function stays an arrow in a board entry, as before; the layering does not change, because the text was already decided in this entry and the plan moves nothing across a boundary. `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop` matches the `--status` hint at `:427`, and on this path `--stop` reads `this`, proceeds, unloads, and writes the stop marker, which the next `--start` removes at `:1187`. The launchd unit-file line is needed for a second reason the plan does not state: a default-label job that `RunAtLoad` loads again at login runs beside the configured-label job, and no `--start` refusal sees it, because the operator does not run `--start` again. That strengthens `[decision-unit-file]`; it needs no amendment.

## (c) Slices and tests

One slice, one branch, one PR: the right size. No ordering question. No open question blocks: `[question-systemd-wording]` is closed.

The bundle-level tests are buildable from the plan alone. `askOldLabel(..., 'start-default', LABEL_ARGS)` fails before the change, and the launchd/systemd variant needs only a second argument array with `systemd` in place of `launchd`.

The end-to-end test, as the plan prescribes it, cannot be built on the existing harness, and the plan does not say so. Read from `fleetctl.test.mjs:2101-2150` on `origin/main`: `startAndReadLabel` uses `stubPlatform` with `loaded: { label, workdir }`, and in that keyed mode the stub's `launchctl` answers `print` as loaded for that label on every call, answers every other subcommand with `exit 113`, and writes no record of any call. So `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop` against it gets `bootout` exit 113, polls until `--wait` (default 30 s), prints `supervisor did NOT unload`, and leaves the default label loaded; the following `--start` refuses `start-default` again. The plan's assertions "the stub received the unload" and "the next `--start` does not refuse" both fail against the stub, not against the code. `stubUnload` (`:2152-2225`) does change state after `bootout`, but it answers loaded for every label, so it reads the configured label as loaded too and the first `--start` refuses with `start`, not `start-default`. Neither stub reproduces the sequence. An unattended agent that follows "extend the test at `:2758` rather than add a new setup" meets a 30-second failing test and must design a stub change the plan does not name. I did not run that sequence; this rests on reading the stub source.

The fix is small and belongs in the same slice, which already edits `stubPlatform`'s JSDoc: in keyed mode, make `bootout`/`disable` for the keyed label write a file in the box (recording the call), make `print` for that label answer `113` once the file exists, and document the new behaviour in the merged JSDoc block. The test should pass `--wait 1` (or similar) to `--stop`, so a regression fails in seconds rather than at the 30-second bound.

## (d) Round-1 amendments

1. Applied. The Approach, the Changelog and the slice's `tests:` comment all name `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`.
2. Applied, with a correction that is right. The Motivation states the agent stop and `supervisor was not loaded`; `[decision-no-stop-marker]` drops the stop-marker claim. On `origin/main` `touch "$(stop_marker)"` sits inside the confirmed-unload branch (`:1450`), and the `else` at `:1466` writes no marker. The moderation's amendment 2 was wrong on that point.
3. Applied as the unit-file line, launchd only.
4. Applied in the text, but not buildable as written; see (c) and remaining amendment 1.
5. Applied. The slice names the test at `:3958`, its new title, and the `--restart` and `--stop, then` exclusions.
6. Applied. `builds:` names `SKILL.md:177`, the TSDoc at `old-label.ts:111-112`, the file-header doc and a changeset with a `plot-fleet` patch bump.
7. Applied. The question is ticked with the `PLOT_FLEET_LABEL` form.
8. Applied. The plan cites `:118`.

Decisions taken against a juror's view:

- `[decision-unit-file]` — sound. Naming the file and no delete command keeps the refusal from deleting anything; the RunAtLoad argument holds, and (b) gives a second reason.
- `[decision-skill-table]` — sound, and it overrules my own round-1 omission correctly: an agent reads `SKILL.md:177` to choose the repair, and the row today prescribes `--restart` or `--stop`, then `--start`, both on the wrong label.
- `[decision-advice-runs]` — sound in intent, and it overrules my round-1 "optional" correctly. Its prescription is incomplete: the stub cannot express the sequence (remaining amendment 1).
- `[decision-no-stop-marker]` — sound; measured above.

No collision. I listed every open PR's files with `gh pr list --state open --json files`: none touches `old-label`, `plot-fleetctl.sh`, `fleetctl.test.mjs` or `skills/plot-fleet/`. I fetched the head of each of the 10 open `Plan:` PRs and grepped its plan file for `fleetctl`, `old-label`, `stubPlatform` and `plot-fleet/SKILL`: zero matches in all but #4105 itself.

## (e) Remaining amendments

1. In the slice's `builds:` and `tests:` comments, name the stub change the end-to-end test needs: `stubPlatform`'s keyed mode records a `bootout` (and `disable`) of the keyed label in a file in the box and answers `print` for that label with `113` after it, and the merged JSDoc block documents this. The test asserts the recorded unload, runs `--stop` with a short `--wait`, and then runs `--start` on the same sandbox and stub.

## Evidence

- Ran: `node --test --test-name-pattern` over the two existing tests at `fleetctl.test.mjs:2758` and `:3958` in this worktree (Node 26.13.1); both pass and show the current advice text.
- Read: `git show origin/main:` of `packages/board/src/server/entry/old-label.ts`, `skills/plot/scripts/plot-fleetctl.sh` (`:90-126`, `:420-430`, `:565-640`, `:1115-1135`, `:1180-1192`, `:1380-1470`), `test/reconcile/fleetctl.test.mjs` (`:2040-2240`, `:2630-2800`, `:3927`, `:3940-4000`), `skills/plot-fleet/SKILL.md` (`:40-46`, `:170-182`), `skills/plot/units/com.plot-pm.fleetd.plist` (`:70-74`); the round-1 panel and juror files.
- Ran: `gh pr list` over open PRs and their files, and a grep of each open plan PR's plan file.
- Did not run the proposed `--stop` then `--start` sequence; the stub finding rests on reading the stub source.
