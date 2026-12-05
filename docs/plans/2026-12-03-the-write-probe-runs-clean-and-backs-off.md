# The write probe runs clean and backs off

> The write probe runs the prompt file with the environment a worker loop gives it, not the caller's, and fleetd reuses a probe answer for the same prompt file instead of running `claude -p` on every tick that has a start.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2778
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Started:** 2026-12-03, Jan Wloka, `bug/the-write-probe-runs-with-the-loop-environment`
- **Started:** 2026-12-04, Jan Wloka, `bug/fleetd-backs-off-a-refused-write-probe`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- The write probe runs the prompt file and the harness without the caller's `PLOT_SESSION_ID`, `PLOT_CAPABILITIES` and `PLOT_MODEL`, and with the `PLOT_AGENT_SETTINGS` the worker loop passes, so a probe started from an agent's shell proves what a dispatched worker runs.
- fleetd reuses a write-probe answer for an unchanged prompt file: a `yes` until the file changes, and a `no` or an unanswered probe for a backoff that doubles up to a bound, so a persistent refusal costs a bounded number of harness runs per day instead of one per tick.

<!-- Board impact: none. The probe's warning line on the supervisor log keeps its text; the backoff adds when the next probe runs. -->

## Motivation

Verified on `origin/main` at `75aeb0d61` on 2026-12-03.

- **The caller's environment.** `writeProbeShell` (`packages/domain/src/adapters/write-probe/write-probe-shell.ts:102-122`) runs the prompt file with `env: { PLOT_PRINT_INVOCATION, PLOT_BRANCH, PLOT_WORKTREE }` on top of the caller's environment (`run-script.ts:126` merges `process.env`), and runs the harness with no `env` at all, so with the caller's whole environment. The prompt file reads `PLOT_SESSION_ID` (`.plot/worker-prompt.sh:54`), `PLOT_CAPABILITIES` (`:98`), `PLOT_MODEL` (`:139`) and `PLOT_AGENT_SETTINGS` (`:159`). A probe run from a shell that carries an agent's session id prints `--session-id <live id>`, and the harness run fails or resumes that session. The worker loop builds this environment itself (`packages/fleet/src/server/entry/worker-loop.ts:1794-1831`).
- **No backoff.** `probeBeforeStarting` (`packages/fleet/src/server/entry/registryd-main.ts:2026-2042`) runs `probe.check` on every tick that has a `worker-start` write and remembers nothing. After a `no`, the queue and the free agents stay as they are, so the next tick probes again. At a 60 s tick that is about 1440 `claude -p` runs a day, each up to 120 s (`DEFAULT_PROBE_TIMEOUT_MS`), and every start stays refused.

## Design

### Approach

- **One environment for the probe.** The domain names the environment a prompt file receives from the loop, from the readings the loop already has (settings path, background deny). The worker loop and the probe adapter both use it. The probe passes it as the full environment of both runs, with `PATH` and `HOME` from the process, and drops every other `PLOT_*` key of the caller.
- **fleetd remembers the answer.** fleetd keeps, per prompt file, the answer, the file's content hash and the time. A `yes` is reused until the hash changes. A `no` or `unanswerable` is reused for a backoff that starts at 5 minutes and doubles to 6 hours, and a changed hash ends the backoff at once. The reuse rule is a domain rule over readings, in the shape of `idleMergeReusable` (`rules/slice-idle.ts`). The memo lives in fleetd's memory; a fleetd restart probes once more.
- **The refusal says when it asks again.** The warning line names the time of the next probe and that editing the prompt file probes at once.

### Open Questions

- [ ] `[question-backoff-bound]` Is 6 hours the right upper bound for a `no`? Recommended: yes. The bound gives at most about 10 harness runs a day for a persistent refusal; a person who fixes the permissions edits the prompt file or restarts fleetd, and both probe at once.
- [ ] `[question-worker-command-env]` The `Worker command` key carries environment assignments (`PLOT_MODEL=opus …`). Does the probe apply them? Recommended: yes, for the keys the prompt file reads, because the dispatched worker runs with them; the probe parses only leading `NAME=value` words and runs no shell.

## Slices

### Clean environment

- `bug/the-write-probe-runs-with-the-loop-environment` — one domain function names the prompt environment, the worker loop and `writeProbeShell` both use it, and the probe drops the caller's `PLOT_SESSION_ID`, `PLOT_CAPABILITIES` and `PLOT_MODEL` <!-- builds: promptEnvOf, the environment a prompt file receives --> <!-- tests: unit tests that fail before the fix: a probe run under a caller with PLOT_SESSION_ID set prints no --session-id; the harness run receives no caller PLOT_MODEL; PLOT_AGENT_SETTINGS from the loop readings reaches the print as --settings; the worker loop's prompt environment is unchanged --> → #3861

### Backoff

- `bug/fleetd-backs-off-a-refused-write-probe` — fleetd reuses a probe answer per prompt file by content hash, with a doubling backoff from 5 minutes to 6 hours after `no` or `unanswerable`, and the warning names the next probe <!-- builds: writeProbeReusable, the probe reuse rule --> <!-- tests: domain tests for the reuse rule: yes is reused until the hash changes; no is reused inside the backoff and not after it; the backoff doubles and stops at the bound; a changed hash ends the backoff; a fleetd test: two ticks with a start after a no run one probe --> → #3866

## Notes

Created on 2026-12-03 from the backlog triage of 2026-12-03 (P3). No sprint exists yet for the next round, so `Sprint:` stays empty.

**Proposed MoSCoW tier for the next sprint:** `Backoff` Must, because a persistent refusal costs about 1440 harness runs a day and refuses every start, which stops an unattended fleet. `Clean environment` Must, because a probe that inherits a live session id refuses a fleet whose workers can write, which is the same stop with a wrong cause.

**Reshaped after checking main:**

- #2778 holds three review rounds on PR #2737. Fixed on main and dropped: the print now carries `--permission-mode` (`write-probe-shell.ts:56-58`, `flagMissingFromPrint`); a non-zero exit, a signal and a spawn failure answer `unanswerable`, not `no` (`:66-70`, `probeRunReading`); an empty or `none` `Worker command` is not probed (`writeProbeNeeded`, `rules/write-probe.ts:51-54`); a prompt file with no print block is not sourced (`:60-64`).
- Still open and planned: the environment (LOW 2 of round 2) and the backoff (MEDIUM of rounds 1 and 2).
- Not planned: the stranded `startAgents` JSDoc (LOW) changes no behaviour.
