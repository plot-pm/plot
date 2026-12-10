# A board test signals no live agent

> A test teardown signals a desk's wrapper group only where the recorded pid is the process that wrote the pid file, so a reused pid never takes down a live fleet agent on the machine that runs the fleet.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #1851
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-board-test-signals-no-live-agent`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- No user-facing change. The board and fleet test teardowns end a fixture's desk wrapper only when its pid file's stamp matches the running process, and the monitors test removes the temp directory it creates.

<!-- Board impact: none. Test helpers only. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05. This plan answers the one member of tracking issue #1851 that this sprint names, #1538 (closed and folded into #1851 on 2026-10-16).

- **A reused pid gets a group kill.** `endDesks` (`packages/board/test/rm-tree.mjs:91-116`) reads `.plot-worker.wrapper.pid`, checks only that the process's command line holds `PLOT_WRAPPER_PID_FILE` (`isWrapper`, `:66-68`), and sends SIGTERM and then SIGKILL to `-pid`. Every real Plot wrapper on the machine carries that string. A fixture's pid file that outlived its wrapper, with the pid reused by a live fleet agent's wrapper, takes down that agent's group. `packages/fleet/test/rm-tree.mjs:91-116` has the same code.
- `signalRecorded` (`test/reconcile/own-process.mjs:230`, with a `group` option) already refuses a pid whose start time disagrees with its pid file's mtime; `test/e2e/monitors-end.test.mjs:224-228` asserts that refusal for a `sleep` impostor.
- **A test leaks its temp directory.** `test/e2e/monitors-end.test.mjs:220` creates `plot-monitors-end-*` with `mkdtempSync` in the real `TMPDIR` and never removes it; `test:e2e` does not run under `owned-run.sh`, so nothing reports it.
- Board tests run on the machine that runs this repository's fleet.

## Design

### Approach

- `endDesks` in both `rm-tree.mjs` copies sends each signal through `signalRecorded(file, signal, { command: 'PLOT_WRAPPER_PID_FILE', group: true })`, which checks the pid file's stamp against the process before it signals the group. A refused pid is left alone and named on stderr.
- The monitors test removes its directory by the exact name `mkdtempSync` returned, in its `finally`.
- The two `rm-tree.mjs` copies stay two copies, as `ci.yml` asks; a test asserts they hold the same `endDesks`.

### Open Questions

None.

## Slices

### Teardown signal

- `bug/a-board-test-signals-no-live-agent` — `endDesks` signals a wrapper group only through `signalRecorded`'s stamp check, in the board and fleet copies, and `monitors-end.test.mjs` removes its temp directory <!-- tests: a test that fails before the fix: a fixture desk whose .plot-worker.wrapper.pid names a live process carrying PLOT_WRAPPER_PID_FILE with a start time later than the file's mtime is not signalled by endDesks; a real fixture wrapper is still ended; the monitors-end test leaves no plot-monitors-end-* entry --> → #3914

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, the triage's tier. A test run can end a live fleet agent on the fleet's machine; the case needs a reused pid. One slice; it fits the week.

**Scope:** #1538 is closed as folded into #1851, and its checklist line in #1851 is unchecked. Both MEDIUM findings of #1538 still hold and are planned. #1538's LOW findings and the other eight members of #1851 stay on the tracking issue, so #1851 stays open after this plan.
