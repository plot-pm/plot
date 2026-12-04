## Implementation brief — a-bitbucket-run-reads-what-the-repository-has (slice: Stop)

- **Plan (canonical):** `docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md` on `main`
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Branch:** `bug/a-stopped-fleet-reads-as-stopped` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 3 of 5. It waits on the two slices above it (`bug/a-repository-without-changesets-owes-none`, `docs/the-bitbucket-guide-names-its-keys`) only through heading order; neither builds on it in code. `bug/a-merged-slice-offers-no-restart` is the next slice and also edits `plot-fleetctl.sh`, so run `git fetch origin` and read `git log origin/main -- skills/plot/scripts/plot-fleetctl.sh` before you start.

### What to build

After a normal `/plot-fleet --stop`, `--status` printed "A --start filled this unit and did not finish" for a fleet nobody had broken. Measured 2026-12-03 in the first Bitbucket run (Plot 2.40.0): `--stop` removes the start marker `.plot/state/fleet-start.done` and keeps the unit file (`skills/plot/scripts/plot-fleetctl.sh:1416`), and `fleet_install_state` reads *unit file present, no marker* as `interrupted` (`:686-689`). A normal stop and a `--start` that died while cutting desks leave the same two facts on disk, so the two cannot be told apart and the first one gets the second one's repair.

The change gives a stop its own record, and four places obey it:

1. **A stop marker.** Add `stop_marker()` beside `start_marker()` (`:504`), machine-local under `.plot/state/` for the reason `start_marker` states: it records what one laptop did. `.plot/state/` is gitignored (`.gitignore:30`). Suggested name: `.plot/state/fleet-stopped`.
2. **`--stop` writes it** in the `elif unload_supervisor; then` arm (`:1408-1416`), next to the `rm -f "$(start_marker)"`, and only there. Write it after the unload is confirmed, never before: the arm that prints `supervisor did NOT unload` keeps the start marker because the run it records is still live, and it must not gain a stop marker. The `else` arm (`supervisor was not loaded`) is unchanged by this slice. A stop of a supervisor that was already gone leaves the readings as they are. If you think that arm should write the marker too, report it; the plan does not settle it.
3. **`--start` removes it.** The clearing already happens before the work at `:1156` (`rm -f "$(start_marker)"`); add the stop marker to that same `rm -f` so that between that line and the completion marker's write every reading is `interrupted`, which is the truth for exactly that window. Do the same on the old-label migration's `rm -f` at `:627`, which removes a unit file and its start marker together.
4. **`fleet_install_state` answers `stopped`** for a unit file with a stop marker and no start marker. Order of the arms after `loaded` is tested first: unit present and stop marker present answers `stopped`; unit present and start marker present answers `installed`; unit present and neither answers `interrupted`; no unit answers `not-installed`. `--status`'s prose arm (`:872-898`) gets a `stopped)` case that says the fleet was stopped by `--stop` and names `/plot-fleet --start`. It must not mention `launchctl bootstrap`, a crash or the log. The `summary:` line keeps its exit codes (0 loaded, 1 not) and `install=` gains the word `stopped`.

Update the doc comment above `fleet_install_state` (the unit-file / marker table at `:634-641`) to carry the new row. State current behaviour; no history of the defect in comments.

### Decisions the plan settles — do not re-derive them

**A stop record, not a timer or a log read.** The alternative was to tell the two states apart by the unit file's mtime or by the last line of `.plot/logs/fleetd.log`. The marker's own header already rejects that shape: a completion marker uses *absence as the signal* — *"no timer, no heuristic, and nothing that has to tell a kill from a crash"* (`:487-491`). A stop is a thing a person did, so it leaves a record; a crash and an interrupted start leave none, and keep reading as before.

**`interrupted` and `installed` keep their meaning.** `installed` (a finished `--start`, then the supervisor gone on its own) is the `died` state the board renders as FLEET STOPPED UNEXPECTEDLY. Do not weaken it: a stop marker is written only on a confirmed unload, so a crash after a start still reads `installed`. A `--start` that did not finish still reads `interrupted`, because `--start` clears both markers before it works.

**The board needs no new code.** `supervisorVerdict` maps `installed` and `loaded-not-running` to `died` and every other word to `down` (`packages/domain/src/rules/supervisor-reading.ts:261`, which reads `install === 'installed' || install === 'loaded-not-running' ? 'died' : 'down'`). `stopped` therefore reads `down` already, and an absent `install=` field is `down` by the compatibility contract at `:247`. Add one case to `packages/domain/test/supervisor-reading.test.ts` that pins `install: 'stopped'` to `down` so the board cannot start reading it as `died` by accident, and add `stopped` to the TSDoc list of words at the top of that file only if it reads wrong without it. The board's bundle `skills/plot/scripts/board/board-server.mjs` is generated: do not read it and do not commit a rebuild.

**Absent is not false.** `fleet_install_state` is called bare by the `--stop` summary's `state:` line and by the test seam, and both keep answering what they answered. Do not make a parameter required.

**The loaded test stays first.** A loaded supervisor reads `running` whatever any marker says (`:643-647`). The stop marker is not consulted for it; after a `--stop` that did not unload, a stale marker must not hide a running fleet. `--start` removes the marker before it loads anything.

### Done when

The plan's slice line is the specification: `plot-fleetctl.sh --stop` writes a stop marker when the supervisor unloads, `--start` removes it, and `--status` reports `install=stopped` for a unit file with a stop marker. Its tests must fail before the fix. They go in `test/reconcile/fleetctl.test.mjs`, beside the `marker:` tests at `:1791-1830`, and use the sandbox and `fakeHome` helpers already there. Assertions that exist because a naive implementation would pass without them:

- **`--status` after `--stop` prints `install=stopped` and none of the interrupted text.** It catches a fix that adds the word to the summary and leaves the prose arm printing "did not finish". Assert on both the `summary:` line and the absence of `A --start filled this unit`.
- **A unit with neither marker still reads `interrupted`, and a unit with the start marker still reads `installed`.** The existing tests at `:1799-1809` keep passing unedited. It catches a fix that makes `stopped` the default for any unit.
- **`--start` after `--stop` removes the stop marker.** Test it with a sandbox where `--start` is interrupted cutting desks (the pattern at `:2478-2495`) and assert the readings are `interrupted`, not `stopped`. It catches a fix that leaves the stop marker in place and reads a half-finished start as a clean stop.
- **A `--stop` whose unload is not confirmed writes no stop marker** and keeps the start marker (the path at `:1426`). It catches a marker written before the unload.
- **A loaded supervisor with a stop marker present reads `running`.** It catches a fix that consults the marker before `loaded`.
- **The exit-code table at `:2134-2141` gains a `stopped` row** (`unit: true`, stop marker, no start marker) that exits 1 and prints `install=stopped`. The board branches on exactly that exit code.
- **The old-label migration removes the stop marker with the unit file.** It catches a stale marker that outlives a unit that was removed.

Plus: a changeset in `.changeset/` for `plot` (description first, `bumps:` last, with `plot-fleet: patch` under `skills:` since `skills/plot-fleet/SKILL.md` documents the `install=` words; read it and add `stopped` where it lists them). Run `./scripts/check-changeset-packages.sh`. Name the local checks command, `node skills/plot/scripts/board/plot-local-checks.mjs`: run it before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

**This slice touches a `.sh` file, so `scripts/check-shell-lines.sh` binds it.** It refuses a pull request whose shell under `skills/` is longer than at its merge base, and the new `stop_marker()`, the `touch`/`date` write, the `stopped` arm of `fleet_install_state` and the `stopped)` prose case each add commands. Growth is paid for in the same change: remove shell elsewhere in `skills/` of at least the same count, or write a rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. It stores no number and has no override. Run `./scripts/check-shell-lines.sh --per-file` and `./scripts/check-shell-lines.sh pr` before you push, and name in the PR what you removed. Adding the stop marker to the two existing `rm -f` calls costs nothing; use that form rather than a new `rm` line.

Arrow functions for anything you write in TypeScript or in a test helper. Do not commit a rebuilt board bundle.

### Bookkeeping

When the PR is created, `plot-open-pr.sh` appends `→ #<number>` to this branch's line in the plan's `## Slices` section. Open the PR with `skills/plot/scripts/plot-open-pr.sh` and never `gh pr create`. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `skills/plot/scripts/plot-fleetctl.sh`, `test/reconcile/fleetctl.test.mjs`, `skills/plot-fleet/SKILL.md` (the `install=` words only), `packages/domain/test/supervisor-reading.test.ts` and the TSDoc at the top of `packages/domain/src/rules/supervisor-reading.ts` if needed, and one changeset. It does not change `supervisorVerdict`'s logic, the `summary:` line's field order or exit codes, `--stop`'s agent loop, or the plan file.

Other slices of this plan: `bug/a-merged-slice-offers-no-restart` follows this one and edits `--status`, the stop summary and the restart controller, so it touches the same file. Keep this slice's diff in `fleet_install_state`, the `install_state` case and the marker lines so the two merge without a conflict. `bug/the-bitbucket-run-messages-name-the-repair` edits `plot-host.sh`, `auto-dispatch.ts`, `default-branch-refresh.ts` and the board's Fleet section, none of which this branch owns. The plan `the-fleet-reviews-a-bitbucket-pull-request` shares no code with this one.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
