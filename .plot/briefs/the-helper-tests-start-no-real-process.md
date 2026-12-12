## Implementation brief — the-helper-tests-start-no-real-process

- **Plan (canonical):** `docs/plans/2026-12-12-the-helper-tests-start-no-real-process.md` on main
- **Approved:** 2026-12-12, jwloka, plan-PR #4197 merged
- **Branch:** `bug/the-helper-tests-start-no-real-process` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the plan's review channel; the code goes through the repo's PR review
- This is the plan's only slice. Nothing waits on it and it waits on nothing.

### What to build

Ten fleetctl tests start a real `sleep 30` and signal it with an expectation that never matches it. `test/reconcile/fleetctl.test.mjs` starts `sleeper` at 10 sites (`:498`, `:537`, `:611`, `:654`, `:704`, `:893`, `:964`, `:1057`, `:1246`, `:4735`) and calls `signalOwn(sleeper, 'SIGTERM', { command: 'lsof -a -p' })` at 12 places (`:509`, `:555`, `:571`, `:587`, `:633`, `:693`, `:735`, `:921`, `:983`, `:1077`, `:1296`, `:4757`). `isOwn` in `test/reconcile/own-process.mjs` requires the command line to contain `lsof -a -p`, so it refuses and sends nothing. Each run leaves up to ten `sleep 30` processes under pid 1. The same issue (#1853) holds five more small test gaps. One slice closes all of them. The plan is canonical; this brief orients.

Seven changes, each with its test:

1. **fleetctl sleepers.** The 12 sleeper calls pass `command: 'sleep 30'`. The two `hung.*` cleanups at `:3813` and `:3836` signal the `lsof` stand-in (`:104`) and keep `lsof -a -p`.
2. **`--status` reads the process list once.** In `skills/plot/scripts/plot-fleetctl.sh`, `process_cwd` (`:310`) runs `ps axww -o args=` once per candidate pid on Darwin. Store the output in a variable before the candidate loop (`:367` calls it) and grep that variable.
3. **Listener test.** One test in `packages/domain/test/` (beside `bounded-run-group-stop.test.ts`) reads `process.listenerCount` for SIGTERM, SIGINT and SIGHUP, runs one bounded run to completion and asserts the counts equal the baseline. `bounded-run-process.ts:121` prepends a listener per ending signal and `finish` removes it.
4. **local-checks control.** `test/reconcile/local-checks.test.mjs:256-266` calls `sandbox()`, which uses `os.tmpdir()` (`:59`). On macOS that path is a symlink. Make the control's directory with `fs.realpathSync(fs.mkdtempSync(...))`, assert the literal path string, and say in the title that the path is a real one.
5. **build.mjs prune.** `packages/board/build.mjs:2385` calls `pruneStaleVendoredHelpers(here, vendoredScripts)`. Add one assertion in `packages/board/test/vendored-helpers.test.mjs` that reads `build.mjs` and checks the call precedes the `for (const name of vendoredScripts)` copy loop. Add two fixtures: `plot-gone.sh.bak` (kept — the `$` anchor at `vendored-helpers.mjs:13`) and a symlink stray (removed, target kept — `:12`).
6. **old-label.** Add a unit test for `packages/board/src/server/entry/old-label.ts` (`readingFrom`, `run`) beside the board package's other entry tests: each verb answers its word and refuses a missing argument. Fix the `plot-old-label.mjs` row of `skills/plot/scripts/README.md` (`:98`) to the 6 `|` characters that `plot-config.sh`'s row has.
7. **Review nits (#1895, #1945).** `jenkinsHostThat` (`packages/domain/test/workflows-agent-loop.test.ts:76`) imports one shared `hostThat` helper in `packages/domain/test/` instead of copying `build-runs-for-sha.test.ts:17`. Replace `jiraKey` (`tracker-issues.test.ts:488`) with `jiraKeyOf`. The test at `:503` ("only exit 4 reads as the connector being unaskable") runs exit 3: add an exit-4 case or rename it truthfully. Merge the `trackerFixture` spender test (`:120`) into the block above it. In the Jenkins `runForSha` tests, the `agentLoop` part derives `checksPassed` from `run.value.conclusion`.

Line numbers come from the plan, read on `2dc31b792`. Re-find each site by name before editing.

### Settled decisions — do not re-derive them

- **The expectation is wrong, not the sleeper.** Do not stop starting the real `sleep 30`; the tests need a real process for `signalOwn` and the stub `ps`. Change the expectation to the real command line. 14 calls pass `lsof -a -p`; only two need it.
- **Teardown assertion (open question `question-teardown-assert`).** If you add one, assert only on the pids the test recorded, never on the whole process list. A whole-list read is the flakiness source #1516 L3 names. The plan's required test is narrower: after the `--status` usage-limit case, no process recorded as `sleeper` is alive. It fails before the change because `sleep 30` survives.
- **One slice (open question `question-one-slice`).** Do not split the branch. Every change is a test or a one-line read change and none blocks another. A reviewer may ask to split.
- **`ps` once.** A stuck `lsof` that starts after the read is not seen until the next run, which the per-pid guard already allowed. Do not add a re-read.
- **The shell gate.** `scripts/check-shell-lines.sh pr` ratchets the shipped shell against its merge base. The `plot-fleetctl.sh` change must add no net line: remove lines or keep the count. Joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment — the gate counts commands. It stores no number and has no override.
- **Do not log in the prune function.** `build.mjs:2386` logs; the prune function does not. The build-call assertion covers that.
- **Dropped findings stay dropped:** #1392 (planned and released), the #1387 changeset line, the #1896 changeset wording, the #1948 coverage figure, and the #1387 LOWs (seam test title, `CONFIG_VITEST` JSDoc, silent `realpathSync` catch).
- **Carried-over rules:** absent is not false; read the exit code, not the emptiness of stdout. A test that reads the real process list must tolerate processes it did not start. New helpers are arrow functions (`export const f = () =>`); do not convert neighbours.

### Done when

The plan's `## Done when` list (its Changelog bullets) is the specification. The plan's `tests:` annotation names the assertions that fail before the change; each is there because a naive implementation passes without it:

- `fleetctl.test.mjs`: no process recorded as `sleeper` is alive after the `--status` usage-limit case. Catches a changed expectation that still matches nothing.
- A `--status` run over two candidate pids calls the stub `ps` once for the args list. Catches a variable that is stored but re-read per pid.
- Listener test: counts after one run equal counts before, and the test fails with the removal in `finish` deleted. Run that mutation once by hand to prove it.
- `local-checks.test.mjs`: the control's repo path equals its realpath and the output line equals the literal path. Catches a rewrite of every path that a symlinked directory hides.
- `vendored-helpers.test.mjs`: the `build.mjs` source holds the prune call before the copy loop; `plot-gone.sh.bak` is kept; a symlinked stray is removed with its target kept.
- old-label unit test: each verb answers its word and refuses a missing argument.

Plus the repo gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` after you commit and before each push, and run what it prints. The suites in the `CI suites` config key run in CI; a failure there comes back as a correction. Do not run `test:e2e` locally and list no full suite. The slice touches a `.sh` file: `scripts/check-shell-lines.sh pr` must pass with no net added line. Add a changeset for the `plot` package with a description of at least 20 characters first and a `bumps:` block last if a shipped skill file changes (`plot-fleetctl.sh` ships under `skills/plot/scripts/`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `test/reconcile/fleetctl.test.mjs`, `test/reconcile/local-checks.test.mjs`, `skills/plot/scripts/plot-fleetctl.sh`, `skills/plot/scripts/README.md` (one row), `packages/board/test/vendored-helpers.test.mjs`, a new old-label unit test under `packages/board/test/`, and the named files under `packages/domain/test/`. The one production change is the `ps` read in `plot-fleetctl.sh`. It changes no domain behaviour and no board code under `packages/board/src`.

The plan is the only one of its sprint (`plot-runs-what-is-installed`) that touches these test files as far as the plan states; check `git branch -r` for other open branches over `fleetctl.test.mjs` before you start, and rebase rather than resolve by hand if one merges first.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
