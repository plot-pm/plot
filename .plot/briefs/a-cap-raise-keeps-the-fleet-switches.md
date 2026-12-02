## Implementation brief — the-fleet-controls-say-who-changed-them (slice: Writer)

- **Plan (canonical):** `docs/plans/2026-12-02-the-fleet-controls-say-who-changed-them.md` on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/a-cap-raise-keeps-the-fleet-switches` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr`
- **Order:** this slice comes first. `bug/fleetctl-prints-the-fleet-controls` waits on it and reads the file this slice writes safely.

### What to build

Issue #3838: an operator switched Auto-dispatch, Auto-review and Auto-verify off, restarted the board and fleetd, and read all three back as `true`. One cause is in the code. `update_parallel_agents_cap` in `skills/plot/scripts/plot-dispatch.sh` (about line 2927) writes `{"autoDispatch":…,"parallelAgents":…}` with `printf`. That drops `machineOverride`, `autoReview`, `autoVerify` and `autoDesign`. `coerce` and `readSwitch` in `packages/fleet/src/shared/fleet-settings-store.ts` then fall back to the `## Plot Config` key for each missing field, so a switch a person set off reads as the config value.

Build two things:

1. **A dispatch bundle that merges `parallelAgents` onto the current settings.** It reads through `readFleetSettings` and writes through `writeFleetSettings`, the path the board's `POST /api/fleet-controls` takes (`packages/board/src/server/fleet-settings.ts`). `update_parallel_agents_cap` calls the bundle and its `printf`/`sed` writer goes away. Add the bundle beside `plot-fleet-size.mjs`, which `plot-dispatch.sh` already calls; `packages/board/build.mjs` builds the shipped bundles into `skills/plot/scripts/board/`.
2. **A write log.** `writeFleetSettings` takes a `source` argument. After the `rename` it appends one JSON line `{at, source, before, after}` to `.plot/state/fleet-controls.jsonl`, beside the controls file. `before` is the file's content as read before the write, or `null` when no file existed. `after` is the clamped settings written. The board's POST passes `board`; the dispatch bundle passes `dispatch`. Update every other caller of `writeFleetSettings` (grep `packages/` and `test/`), so no call has an unnamed source.

### Settled decisions — do not re-derive them

- **A failed log append does not fail the write.** The control write is a person's act, and `writeFleetSettings` already throws on a failed control write on purpose (its TSDoc says why). The log is the opposite case: catch the append error, print one warning to stderr, and leave the written file in place. A test must hold this.
- **`before` is the file as read, not the merged defaults.** With no file, `before` is `null`. Do not log config-seeded defaults as if they were on disk; that would hide the exact fact the log exists to show.
- **Merging through `readFleetSettings` writes all six fields.** After a cap raise the file holds config-seeded values for any switch the file did not hold. This matches what the board's POST already does, and it is the accepted shape. Do not add a "write only parallelAgents" path to the store; that is the lossy writer this slice removes.
- **No log cap and no rotation.** A control write is a click or a cap raise, a few lines a day (plan open question `question-log-size`).
- **No timestamps in `fleetd.log`.** That touches every fleetd log writer and the plan files it as its own issue (`question-fleetd-log-timestamps`). Do not widen the slice to it.
- **Two-roots question.** `fleetSettingsPath` resolves under `repoRoot`, not the common git dir. The second slice names the resolved path in its output. Do not move the file here.
- **Do not hand-write the JSON from shell.** The shell caller asks the bundle and decides nothing; the plan's rule is that no writer drops a field because there is one writer.
- Carried over from the repo: absent is not false (a missing file means ask the config, as `readFleetSettings` does); read the exit code of the bundle, not the emptiness of its output; a bundle that fails must not leave `update_parallel_agents_cap` reporting a raise that did not happen.

### Done when

The plan's `## Done when` list is the specification (this plan's tests are in its Slices entry). Lifted assertions, each with what a naive fix would miss:

- **A file with `autoReview:false` and `autoVerify:false` keeps both after a dispatch cap raise.** It must fail on `main` before the fix. A test that starts from a file holding only `autoDispatch` and `parallelAgents` passes with the old code too and proves nothing.
- **Every write through the board POST and through the cap raise appends exactly one line with its `source`, and `before` and `after` hold the full objects.** A test that checks only the line count passes with a log that has no source.
- **A first write with no file logs `before: null`.**
- **A failed append leaves the controls file written and prints one warning.** Make the append fail with a directory in place of the log file, not by mocking `fs`.
- **A cap raise that changes nothing still logs.** The log says who wrote, so do not skip a write whose values match.

Plus the repo gates: the shipped bundle under `skills/plot/scripts/board/` is generated, so do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`); a changeset in `.changeset/` naming package `plot`, description first and the `bumps:` block last (`plot-dispatch` patch, and `@plot-pm/board` if the board package changes), with a `plan:` line inside the comment block. Write new functions as arrows. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice removes about 15 shell lines from `update_parallel_agents_cap` and adds a bundle call, so the count must go down. Do not join statements with `;` or `&&` to hit the number; the gate counts commands.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section.

### Scope guard

This branch owns: `packages/fleet/src/shared/fleet-settings-store.ts`, `packages/board/src/server/fleet-settings.ts`, the callers of `writeFleetSettings`, the new dispatch bundle and its `packages/board/build.mjs` entry, `update_parallel_agents_cap` in `skills/plot/scripts/plot-dispatch.sh`, the tests for these, and the changeset.

Not this branch: `skills/plot/scripts/plot-fleetctl.sh` and the `controls:` line, which belong to `bug/fleetctl-prints-the-fleet-controls`. Other slices in `plot-builds-axsy` may touch `plot-dispatch.sh`; keep your change to `update_parallel_agents_cap` and its call site so a merge conflict stays small.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
