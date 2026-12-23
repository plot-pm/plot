# The helper tests start no real process

> Ten fleetctl tests start a real `sleep 30` and signal it with an expectation that never matches it, so each run leaves up to ten `sleep 30` processes under pid 1, and the same open issue holds five more small test gaps: the bounded-run signal handlers, the local-checks control fixture, the build.mjs prune call, the old-label entry and the test nits of two reviews. One slice closes them.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #1853
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4197 merged
- **Started:** 2026-12-12, Jan Wloka, `bug/the-helper-tests-start-no-real-process`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-15, v3.0.0

## Changelog

- The fleetctl tests end the `sleep 30` they start. They pass `command: 'sleep 30'` to `signalOwn`, and a test run leaves no `sleep 30` behind.
- `--status` reads the process list once per block instead of once per candidate pid.
- A test proves a finished bounded run removes its SIGTERM, SIGINT and SIGHUP listeners.
- The local-checks control runs in a directory that has no symlink, and its title says so.
- A test proves `build.mjs` calls the vendored-helper prune before the copy loop, and the prune tests pin the `$` anchor and the symlink arm.
- `old-label.ts` has a board unit test, and its README row has the same cell count as its neighbours.
- The review nits on #1895 and #1945 close: one shared Jenkins host helper, no forwarding wrapper, an honest test name and no duplicated fixture tests.

<!-- Board impact: none on the plan format, the template, the board or the `docs/plans` layout. The plan changes tests, one helper script's read of the process list, and one README row. -->

## Motivation

#1853 tracks six closed review follow-ups (#1284, #1387, #1392, #1396, #1516, #1584), and #1896 and #1948 carry two more review follow-ups of the same kind. A 2026-12-11 re-triage found findings from each still holding; this plan re-verified them on `origin/main` at `2dc31b792` on 2026-12-12.

Holding findings:

- **#1516 M1, wider than reported.** `test/reconcile/fleetctl.test.mjs` starts `sleep 30` as `sleeper` at 10 sites (`:498`, `:537`, `:611`, `:654`, `:704`, `:893`, `:964`, `:1057`, `:1246`, `:4735`) and signals it at 12 `signalOwn` calls with `signalOwn(sleeper, 'SIGTERM', { command: 'lsof -a -p' })`. `isOwn` in `test/reconcile/own-process.mjs` requires the command line to contain `lsof -a -p`, so it refuses and sends nothing. 14 calls pass that command; only `:3813` and `:3836` signal the `lsof` stand-in that the stub starts (`:104`) and need it. The issue named two sites.
- **#1516 L2.** `process_cwd` in `skills/plot/scripts/plot-fleetctl.sh:313` runs `ps axww -o args=` once per candidate pid on Darwin, to find a stuck `lsof` an earlier run left. The board runs `--status` about every 5 s.
- **#1284.** `bounded-run-process.ts:121` prepends a listener per ending signal, and `process.listenerCount` appears in no test except the fixture `bounded-run-group-standin.mjs`, which uses it for the caller's own listener. No test asserts that a finished run restores the counts.
- **#1387 MEDIUM.** `test/reconcile/local-checks.test.mjs:256-266` calls `sandbox()`, which uses `fs.mkdtempSync(path.join(os.tmpdir(), ...))` (`:59`), and expects `fs.realpathSync(repo)`. On macOS `os.tmpdir()` is a symlink, so the control is symlinked and a change that rewrites every path passes it.
- **#1396.** `packages/board/build.mjs:2385` calls `pruneStaleVendoredHelpers(here, vendoredScripts)`; `packages/board/test/vendored-helpers.test.mjs` never reads `build.mjs`. Its fixtures hold no `plot-gone.sh.bak` (the `$` anchor at `vendored-helpers.mjs:13`) and no symlink (`:12`).
- **#1584.** `packages/board/src/server/entry/old-label.ts` has no unit test; only `test/reconcile/fleetctl.test.mjs` reaches it through the bundle. The `plot-old-label.mjs` row of `skills/plot/scripts/README.md` (`:98`) has 3 `|` characters where `plot-config.sh`'s row has 6.
- **#1896 and #1948.** `jenkinsHostThat` (`packages/domain/test/workflows-agent-loop.test.ts:76`) still copies `hostThat` (`build-runs-for-sha.test.ts:17`). `jiraKey` at `tracker-issues.test.ts:488` still only forwards to `jiraKeyOf`. The test at `:503` is still named "only exit 4 reads as the connector being unaskable" and runs exit 3. The `trackerFixture` spender test (`:120`) still repeats the spender block above it.

Dropped as no longer holding or not owed:

- **#1392** is already planned and released.
- **#1387** changeset line: `CHANGELOG.md:7031` already says the change is defensive and that #1317 stays open.
- **#1896** changeset wording and **#1948** coverage figure: both ship in released changelog entries, which are history.
- **#1396** "logs the removed name": the prune function does not log; `build.mjs:2386` logs, and the build test below covers it.
- **#1387** LOWs on the seam test title, the `CONFIG_VITEST` JSDoc and the silent `realpathSync` catch: outside the scope this plan keeps.

## Design

### Approach

- **`[decision-sleep-expectation]` The tests signal `sleep 30` with `command: 'sleep 30'`.** The 12 sleeper calls change; the two `hung.*` cleanups keep `lsof -a -p`. A final assertion in the sandbox teardown reads `ps` and fails when a `sleep 30` the test recorded is still alive, so a wrong expectation fails the test that caused it rather than leaking.
- **`[decision-ps-once]` `--status` reads the process list once per block.** `plot-fleetctl.sh` stores the `ps axww -o args=` output in a variable before the candidate loop, and `process_cwd` greps that variable. A stuck `lsof` that starts after the read is not seen until the next run, which the per-pid guard already allowed. The change removes lines or keeps the count, because `check-shell-lines.sh` ratchets the shipped shell.
- **`[decision-listener-test]` One test in `packages/domain/test/` proves the removal.** It reads `process.listenerCount` for the three signals, runs one bounded run to completion, and asserts the counts equal the baseline. The test fails when the removal in `finish` is deleted.
- **`[decision-control-real]` The local-checks control makes its directory with `fs.realpathSync(fs.mkdtempSync(...))`, asserts the literal path string and names a real path in its title.** The title says the path is a real one.
- **`[decision-prune-call]` One assertion proves `build.mjs` calls the prune before the copy loop.** It reads `build.mjs` and checks that the call precedes the `for (const name of vendoredScripts)` copy loop. The prune fixtures gain `plot-gone.sh.bak` (kept) and a symlink stray (removed, target kept).
- **`[decision-old-label-unit]` `old-label.ts` gets a unit test for `readingFrom` and `run`.** The test lives with the board package's other entry tests and asserts each verb's output word. The README row gets the missing cells in the neighbours' form.
- **`[decision-nits]` The #1895 and #1945 nits close in the test files.** `jenkinsHostThat` imports one shared `hostThat` helper in `packages/domain/test/`; `jiraKey` is replaced by `jiraKeyOf`; the exit-4 test gets an exit-4 case or a truthful name; the duplicated `trackerFixture` tests merge into the existing blocks; the `agentLoop` part of the Jenkins `runForSha` tests derives `checksPassed` from `run.value.conclusion`.

### Open Questions

- [ ] `[question-teardown-assert]` Does the sandbox teardown assert that no recorded `sleep 30` survives, or does the corrected expectation suffice? The assertion reads the real process list, which #1516 L3 names as a source of flakiness. Recommendation: assert only on the pids the test recorded, never on the whole list.
- [ ] `[question-one-slice]` One branch spans `test/reconcile`, `packages/domain/test`, `packages/board` and one shell helper. Recommendation: one slice, because every change is a test or a one-line read change and no part blocks another; split at review if the diff is too wide.

## Slices

### The helper tests start no real process

- `bug/the-helper-tests-start-no-real-process` — the fleetctl tests end their `sleep 30`, `--status` reads the process list once, and the bounded-run, local-checks, prune, old-label and review-nit tests close their gaps <!-- builds: command: 'sleep 30' at the 12 sleeper calls in test/reconcile/fleetctl.test.mjs, the ps read before the candidate loop in skills/plot/scripts/plot-fleetctl.sh, a listener-count test beside bounded-run-group-stop.test.ts, the realpath control in test/reconcile/local-checks.test.mjs, the build.mjs call assertion and two fixtures in packages/board/test/vendored-helpers.test.mjs, an old-label unit test under packages/board/test and the README row, the shared host helper and the nit fixes in packages/domain/test --> <!-- tests: tests that fail before the change. fleetctl.test.mjs: after the --status usage-limit case no process recorded as sleeper is alive (fails before: sleep 30 survives). A --status run over two candidate pids calls the stub ps once for the args list (fails before: one call per pid). bounded-run listener test: counts after one run equal counts before, and fail with the removal in finish deleted. local-checks.test.mjs: the control's repo path equals its realpath and the output line equals the literal path. vendored-helpers.test.mjs: build.mjs source holds the prune call before the copy loop; plot-gone.sh.bak is kept; a symlinked stray is removed with its target kept. old-label unit test: each verb answers its word and refuses a missing argument. --> → #4202

## Notes

Created on 2026-12-12 from issue #1853, re-triaged 2026-12-11 and re-verified on `origin/main` at `2dc31b792`. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

No domain behaviour changes. The only production change is the one `ps` read in `plot-fleetctl.sh`; `check-shell-lines.sh pr` must pass, so the change adds no net shell line. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before the push, and do not run `test:e2e` locally.

**Proposed MoSCoW tier:** Should.
