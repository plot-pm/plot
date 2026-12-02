## Implementation brief — the-fleet-controls-say-who-changed-them (slice: Status)

- **Plan (canonical):** `docs/plans/2026-12-02-the-fleet-controls-say-who-changed-them.md` on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/fleetctl-prints-the-fleet-controls` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — Auto-review reads the PR

This slice waits on the Writer slice, `bug/a-cap-raise-keeps-the-fleet-switches`. It merged as #3845 (`d00c0290f`), so the slice is startable and the log file `.plot/state/fleet-controls.jsonl` exists on main.

### What to build

Issue #3838: an operator switched Auto-dispatch, Auto-review and Auto-verify off, stopped the board and fleetd, started both, and read all three back as `true`. `plot-fleetctl.sh --start` and `--status` print the supervisor and the agents and name no control, so the operator could not see before work started that the fleet would dispatch. Print one line of the controls in force in both modes:

```
controls: auto-dispatch off, auto-review on (config), auto-verify off, auto-design off, cap 3 — /path/to/.plot/state/fleet-controls.json
```

- Read the settings through `readFleetSettings` (`packages/fleet/src/shared/fleet-settings-store.ts`), not through `jq` or `grep` over the file. The shell must not hold a second reader of the six fields.
- Name `(config)` after a switch the file does not hold. `readFleetSettings` merges file and config and does not say which source answered a switch. `readSwitch` (same file) does read the file first. Add the source question to the store (for example, which keys the file holds) rather than re-parsing the file in the new code.
- Name the resolved file path in the line (plan Open Question `question-two-roots`, recommendation taken). `fleetSettingsPath(repoRoot)` resolves under the repo root and not under the common git dir, so a board and a fleetd started from two checkouts can read two files. The path on the first `--status` shows a split. Do not move the file in this slice.
- `--start` prints the line before the supervisor loads: before the `plot-write-probe.mjs` call and the load step in the `--start`/`--restart` arm, and in `--dry-run` too. `--restart` shares that arm; print there as well, since the same operator question applies.
- `--status` prints the line before the `summary:` line. Do not change the `summary:` line. Check which callers parse `--status` output (`grep -rn "summary:" packages skills test`) before you place the new line.

### Decisions the plan settles — do not re-derive them

- **A bundle, not shell.** The controls are read by the domain's reader. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base, and it stores no number and has no override. Add the line through a bundle called with one `node` statement, modelled on `plot-fleet-cap.mjs` (`packages/fleet/src/server/entry/fleet-cap.ts`, merged in #3845: entry file, `packages/fleet/build.mjs` entry, `bundles.generated.ts`, a row in `skills/plot/scripts/README.md`, which `scripts/check-helper-table.sh` gates). Read `git show d00c0290f --stat` for the full set of files such a bundle touches. Where the new shell lines exceed the removed ones, remove shell elsewhere in the same change or put the formatting in the bundle; the gate counts commands, and `;`, `&&` or `fi`-folding is not a payment.
- **The line formatting is the domain's or the bundle's, not the shell's.** Put the wording (`on`, `off`, `(config)`, the cap, the path) in a function with a unit test, so a unit test can assert it without a shell.
- **No `fleetd.log` timestamps.** Plan Open Question `question-fleetd-log-timestamps`: not in this plan; it touches every log writer. File an issue if you want it tracked; do not build it here.
- **No log cap.** `question-log-size`: no. Do not touch the writer from the Writer slice.
- **Absent is not off.** A missing file prints every switch as `(config)` with the config's value; it does not print `off`. A file that does not parse reads as the config as well (`readFleetSettings` falls back). Do not invent a third wording.
- **The index never says no.** Not relevant to this slice; do not read `.plot/state/index/` for the controls.

### Done when

The plan's slice line is the specification: `plot-fleetctl.sh --start` and `--status` print the controls in force, naming a switch read from config and the file's path. The plan's test line, as contract tests in `test/reconcile/fleetctl.test.mjs` (4,374 lines; reuse its sandbox helpers):

- `--status` with a file holding `autoDispatch: true` prints `auto-dispatch on`. A naive implementation that prints the config value passes unless the config says `false`; set the config key to `false` in the sandbox.
- `--status` with no file prints every switch as `(config)`.
- `--start --dry-run` prints the line, and `--start` prints it before the supervisor loads. Assert the order against the first output line of the load step (the probe or the `loaded` line), because a line printed after the load passes a presence-only test and misses the point of the slice.
- A file holding two of six switches prints those two without `(config)` and the other four with it. This catches a reader that treats a half-written file as all-or-nothing.
- The exit code of `--status` stays 0 for loaded and 1 for not loaded. The new line must not change it (the last two lines of the arm are `supervisor_loaded; exit $?`).

Plus: a changeset (`.changeset/<slug>.md`, package `plot`, description first, `bumps:` block last, a description of 20 characters or more); no `board-server.mjs` or other generated bundle in the diff (`scripts/check-no-bundle-diff.sh`); a row in `skills/plot/scripts/README.md` for a new script. Run `node skills/plot/scripts/board/plot-local-checks.mjs` after each commit and before each push, and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves) and never with `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line under `### Status` in the plan's `## Slices` section. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `skills/plot/scripts/plot-fleetctl.sh` (the `--status` arm near line 779 to the `summary:` line, and the `--start`/`--restart` arm from line 1006), one new bundle entry under `packages/fleet/src/server/entry/` with its build and README entries, a reader addition in `packages/fleet/src/shared/fleet-settings-store.ts` if the `(config)` source needs one, and `test/reconcile/fleetctl.test.mjs`.

In flight at dispatch:

- `bug/fleetctl-restart-reads-the-bundle-and-main-checkouts` (desk `desk-fa08e94f`) also edits `plot-fleetctl.sh`: 21 insertions and 16 deletions around the restart arm. Expect a merge conflict in the `--start`/`--restart` arm. Rebase onto main after it merges and keep both sides.
- `bug/a-cap-raise-keeps-the-fleet-switches` is merged. Do not change `writeFleetSettings`, its log append or `plot-fleet-cap.mjs`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
