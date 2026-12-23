# A gone desk does not stop the restart

> `plot-fleetctl.sh --start` restarts the branches the last `--stop` recorded; a recorded desk that no longer exists makes the restart throw `ENOENT`, which loses every other recorded branch. A domain rule skips such a branch with one named line, the pass restarts the rest and drops the skipped entry from the record, and the shell reports a non-zero exit of the restart pass instead of ignoring it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-what-is-installed
- **Issue:** #4227
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-14, jwloka, plan-PR #4228 merged
- **Started:** 2026-12-14, Jan Wloka, `bug/a-gone-desk-does-not-stop-the-restart`
- **Delivered:** 2026-12-14
- **Released:** 2026-12-15, v3.0.0

## Changelog

- `plot-fleetctl.sh --start` skips a recorded branch whose desk is gone, prints `<branch>: skipped — worktree gone`, restarts every other recorded branch, and drops the skipped entry from `.plot/state/fleet-stopped.json`.
- A recorded branch that the PR index settles as merged reads `skipped — worktree gone, branch merged`.
- A restart that throws for one branch is reported as that branch's failure, the branch stays in the record, and the pass restarts the rest.
- `plot-fleetctl.sh --start` prints one warning line where the restart pass exits non-zero, and still loads the agents.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board does not read `fleet-stopped.json`. -->

## Motivation

Issue #4227 (filed 2026-12-14, Plot 2.47.0) reports an uncaught `Error: ENOENT … .plot-worker.continue.lock.<pid>.tmp` from `plot-restart-stopped-command.mjs` in two repositories after an upgrade, when the record named `.worktrees/infra-layer-contracts-2` and a later merge had removed that desk.

Verified on `origin/main` at `f2c27d01f` on 2026-12-14. The issue holds, and no merged PR since 2026-12-10 touches the files below.

- **The record carries a desk path per branch.** `--stop` writes `{branches, worktrees, at}` through `mergeStopped` (`plot-fleetctl.sh:1423`, `packages/domain/src/entities/fleet-stopped.ts`). Nothing removes an entry when the desk or the branch goes away, so the entry waits for the next `--start`, days later.
- **The recorded path stands in for a pulse lookup without a check.** `restartRecorded` (`packages/fleet/src/server/entry/restart-stopped-command.ts`) passes `found.worktrees?.[branch]` to `restartBranch` as `worktree`. In `restartBranch` (`packages/fleet/src/shared/restart-command.ts`) a non-empty `input.worktree` skips both the pulse refusal and `deskFromOrigin`, so the path reaches `continueOnDesk` with no existence check.
- **The lock take throws.** `continueOnDesk` takes the desk's continue lock, and `publishLock` (`packages/fleet/src/shared/continue-lock.ts`) calls `fs.writeFileSync` on `<desk>/.plot-worker.continue.lock.<pid>.tmp`. In a missing directory that call throws `ENOENT`, which no caller catches.
- **The throw ends the pass.** The `for` loop in `restartRecorded` has no `try`, so the first throw leaves every later branch unrestarted and the record unchanged. The next `--start` throws on the same entry.
- **The shell ignores the exit code.** `plot-fleetctl.sh` runs with `set -uo pipefail` and no `-e`, and `:1295` calls the bundle as a bare command. The supervisor is already loaded and `plot-dispatch.sh --start` runs next, so the only trace is the stack trace in the output.
- **The existing test coverage stops short.** `packages/fleet/test/unit/restart-stopped-command.test.ts` and `test/reconcile/fleetctl.test.mjs:660-700` keep every recorded desk on disk.

A merged branch whose desk still exists is not affected: the index's merged reading makes `restartWorker` refuse `merged`, and `restartKept` drops that entry. Only a desk that is gone, merged or not, throws.

## Design

### Approach

- **`[decision-rule-in-domain]` One domain rule decides what a recorded entry does.** `stoppedEntryDecision` in a new `packages/domain/src/rules/stopped-entry.ts` takes readings as values, `{ worktree: string | undefined, deskExists: boolean | 'unread', mergedPr: number | null }`, and answers `{ kind: 'restart' }` or `{ kind: 'skip', reason: 'worktree-gone' | 'worktree-gone-merged' }`. A recorded path that does not exist answers `skip`; `mergedPr` only changes the reason, because a merged branch with an existing desk already reaches `restartWorker`'s `merged` refusal. A branch with no recorded path answers `restart`, so the pulse lookup and `deskFromOrigin` stay as they are. An `unread` existence answers `restart`, and the controller decides. The rule is an arrow function with factual TSDoc, exported from `packages/domain/src/index.ts`.
- **`[decision-keep-rule]` The record follows the decision.** `restartKept` gains no new word. The pass treats a `skip` as `done`, so the skipped branch leaves the record on the same write-back that already drops a started or finally refused branch, and the file is cleared where nothing is kept. `RESTART_FINAL_REFUSALS` keeps its list.
- **`[decision-readings-in-controller]` The entry reads the world and asks the rule.** `restartRecorded` reads each recorded path with `fs.existsSync` (a `deskExists` seam in `RestartRecordedDeps`, so a test needs no real desk) and the index's merged reading through the readers `adapterReaders` already builds, then calls `stoppedEntryDecision` before `restartBranch`. A `skip` prints `<branch>: skipped — worktree gone` or `<branch>: skipped — worktree gone, branch merged` to `write` as one line and goes on to the next branch.
- **`[decision-throw-is-failed]` A throw is one branch's failure.** `restartRecorded` wraps `restart` in `try`/`catch` and turns a throw into `{ kind: 'failed', error }`, the answer shape it already prints and keeps. One unexpected error therefore costs one branch and no other.
- **`[decision-exit-code]` The restart pass exits 1 where a branch failed or the write-back failed, and 0 otherwise.** A skip and a refusal exit 0, as today. Today the write-back failure exits 0 and is only warned; it now exits 1, because a record that cannot be updated repeats the same restarts on the next `--start`.
- **`[decision-shell-reports]` `plot-fleetctl.sh --start` reports a non-zero exit and goes on.** The call at `:1295` captures `$?` and prints `plot-fleetctl: restart of stopped branches exited <code> — see above` to stderr where it is not 0. It does not abort: the supervisor is loaded, and agents with no restarted desks are still wanted. The shell decides nothing about the entries.
- **`[decision-no-origin-resume]` A gone desk is not re-cut at `origin/<branch>`.** `originResume` could cut a new desk for an unmerged branch with work on origin. The record names what `--stop` stopped on a particular desk, and a person removed that desk since, so the pass skips it and names it; `plot-restart-command` on the branch still cuts one on request.

### Open Questions

- [ ] `[question-origin-resume]` Does a gone desk of an unmerged branch with work on origin restart through `deskFromOrigin` instead of a skip? Recommendation: skip, because the removal was deliberate and the printed line names the branch for a person to restart.
- [ ] `[question-exit-code]` Does `plot-fleetctl.sh --start` itself exit non-zero where the restart pass did? Recommendation: no, it prints the line and continues, so a stale entry never blocks loading the supervisor and the agents.
- [ ] `[question-stop-prunes]` Does `--stop`'s `mergeStopped` also drop entries whose desk is gone when it merges a new list? Recommendation: no, in this slice; the start-side skip covers every record, including one an older Plot wrote.

## Slices

### The restart skips a gone desk

- `bug/a-gone-desk-does-not-stop-the-restart` — `stoppedEntryDecision` skips a recorded branch whose desk is gone, the pass restarts the rest and writes back the kept ones, a throw fails one branch only, and the shell prints a non-zero exit of the pass <!-- builds: stoppedEntryDecision in packages/domain/src/rules/stopped-entry.ts and its export, the deskExists seam, the skip line, the try/catch and the exit code in packages/fleet/src/server/entry/restart-stopped-command.ts, the exit-code line after the call at plot-fleetctl.sh:1295 --> <!-- tests: tests that fail before the change. packages/domain/test/stopped-entry.test.ts: a recorded path that does not exist skips as worktree-gone, with a merged PR reads worktree-gone-merged, an existing path restarts, no recorded path restarts, an unread existence restarts (fails before: the export is missing). packages/fleet/test/unit/restart-stopped-command.test.ts: a record of three branches whose first desk is gone and whose restart controller throws ENOENT for a missing desk restarts the other two, prints one skipped line naming the first, and clears the record (fails before: the run rejects with ENOENT and the record is unchanged); a restart that throws for an existing desk keeps that branch and restarts the rest; a failed write-back exits 1. test/reconcile/fleetctl.test.mjs: the bundle run over a record naming a removed desk exits 0, prints the skipped line and no stack trace, and the shell prints the exit-code line where a stub bundle exits 1 and still runs dispatch (fails before: the bundle exits non-zero with a stack trace) --> → #4231

## Notes

Created on 2026-12-14 from issue #4227. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it; the issue's sprint is `plot-runs-what-is-installed`.

The slice stays one branch. The rule, the entry and the shell line change together, and the fails-first tests need the rule and the pass in the same change.

The decision sits in the domain as readings in, answer out, per "The Layering Rule" and "Every rendered state is a domain property". The shell prints what the bundle exit code says and decides nothing.

**Docs to update:** the TSDoc of `restartRecorded` and `run`; the `--start` paragraph of `skills/plot-fleet/SKILL.md` where it describes the restart of stopped branches.

**Proposed MoSCoW tier:** Should. The defect stalls the restart of every other stopped branch and prints a stack trace in place of a reason, but it loses no work and merges nothing; a person restarts the branches by hand.
