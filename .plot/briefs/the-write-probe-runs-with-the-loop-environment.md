## Implementation brief — the-write-probe-runs-clean-and-backs-off (slice: Clean environment)

- **Plan (canonical):** docs/plans/2026-12-03-the-write-probe-runs-clean-and-backs-off.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/the-write-probe-runs-with-the-loop-environment` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (Review: pr)

This slice comes first. `bug/fleetd-backs-off-a-refused-write-probe` (slice `Backoff`) waits on it and touches `registryd-main.ts` and a new reuse rule.

### What to build

The write probe proves that a dispatched worker can write, but it runs with the wrong environment. `writeProbeShell` (`packages/domain/src/adapters/write-probe/write-probe-shell.ts`, the `run('bash', …)` call near line 102) passes `env: { PLOT_PRINT_INVOCATION, PLOT_BRANCH, PLOT_WORKTREE }` on top of the caller's whole environment (`run-script.ts` merges `process.env`). The harness run (`run(harness, [...flags, '-p', prompt], …)`) passes no `env`, so it gets the caller's whole environment. `.plot/worker-prompt.sh` reads `PLOT_SESSION_ID` (line 54), `PLOT_CAPABILITIES` (98), `PLOT_MODEL` (139) and `PLOT_AGENT_SETTINGS` (159). A probe started from an agent's shell prints `--session-id <live id>`, and the harness run fails or resumes that live session. The probe then reports a refusal for a wrong cause, and fleetd refuses every start.

Build one domain function, `promptEnvOf`, that names the environment a prompt file receives from the loop, computed from readings the loop already has (settings path, background deny). The worker loop (`packages/fleet/src/server/entry/worker-loop.ts`, the `env` block near lines 1794-1831 plus `PLOT_AGENT_SETTINGS` at about 1829) and `writeProbeShell` both call it. The probe passes the result as the FULL environment of both runs, with `PATH` and `HOME` taken from the process, and drops every other `PLOT_*` key of the caller. The probe has no session, so it sets no `PLOT_SESSION_ID`, `PLOT_CAPABILITIES` or `PLOT_MODEL`. It does pass the `PLOT_AGENT_SETTINGS` the loop passes, so the print carries `--settings`.

The plan is canonical; this brief orients.

### Settled decisions — do not re-derive them

- **Full environment, not a deny-list.** Dropping three named keys from the caller's environment leaves every future `PLOT_*` key a leak. The probe builds its environment from `promptEnvOf` plus `PATH` and `HOME`, and inherits nothing else `PLOT_*`.
- **One function for the loop and the probe.** A second copy in the adapter drifts from the loop. Layering: the function lives in the domain (arrow function, no runtime imports beyond zod, TSDoc states facts only); the adapter imports it. The adapter is the only place that reaches the process.
- **The worker loop's prompt environment must not change.** A test pins the loop's environment before and after the extraction.
- **Open question `[question-worker-command-env]`:** the recommended answer is yes. The `Worker command` key carries leading `NAME=value` words (`PLOT_MODEL=opus …`), and the dispatched worker runs with them. If the plan's question is still open when you reach it, implement the recommendation only for the keys the prompt file reads, parse only leading `NAME=value` words, run no shell, and report the choice in the PR body. If this widens the slice, stop and report instead.
- **Absent is not false; read the exit code, not the emptiness.** Keep the existing `unanswerable` readings (non-zero exit, signal, spawn failure) as they are. Do not change `probeRunReading`, `flagMissingFromPrint`, `writeProbeNeeded` or the print-block check.

### Done when

The plan's slice tests are the specification. Unit tests that fail before the fix:

1. A probe run under a caller with `PLOT_SESSION_ID` set prints no `--session-id`. This catches the live-session leak.
2. The harness run receives no caller `PLOT_MODEL`. A test that checks only the print passes without this.
3. `PLOT_AGENT_SETTINGS` from the loop readings reaches the print as `--settings`.
4. The worker loop's prompt environment is unchanged. This catches an extraction that alters the loop.

Plus: add a changeset with a `bumps:` block last (description first; package `plot`; no hand-edited versions). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction; list no full suite. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bite; if it does, pay for growth in the same change. Run `nvm use` (Node 26) and `pnpm install` first. Commit no generated board bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (never `gh pr create`); it records `→ #<number>` in the plan. Never edit the plan on your branch. Push the first real commit as soon as it exists, and push again after any rebase.

### Scope guard

This branch owns `packages/domain/src/adapters/write-probe/`, the new `promptEnvOf` rule and its tests in `packages/domain`, and the environment block of `packages/fleet/src/server/entry/worker-loop.ts`. It does not own `registryd-main.ts` `probeBeforeStarting`, the backoff, the reuse rule or the warning text; those belong to `bug/fleetd-backs-off-a-refused-write-probe`. No other branch of this plan is in flight. If you find something the plan did not anticipate, report it rather than improvising outside scope.
