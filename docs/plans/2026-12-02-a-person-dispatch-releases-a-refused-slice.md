# A person's dispatch releases a refused slice

> A person's dispatch of a slice removes that slice's line from the refused-slices record, and the dry run and the tick line name the hold and the command that releases it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3837
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Started:** 2026-12-02, Jan Wloka, `bug/a-person-dispatch-releases-a-refused-slice`
- **Started:** 2026-12-02, Jan Wloka, `bug/the-dry-run-names-a-refused-hold`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- A person's dispatch of a slice (`plot-dispatch-command.mjs`, the board's Dispatch button, `plot-dispatch.sh <slug>`) releases a refused hold on that slice, so a free agent takes it on the next tick.
- `plot-dispatch.sh --dry-run` reports a slice the supervisor holds as refused, with who refused it, when, and the command that releases it. The supervisor's `held on refused` line names the same command.

<!-- Board impact: the Dispatch button releases the hold through the same controller; no plan-format, template or docs/plans change. -->

## Motivation

Issue #3837, verified on `origin/main` on 2026-12-02:

- **Nothing removes a line.** `RefusedSliceRecord` (`packages/domain/src/ports/refused-slices.ts:32-64`) has `has`, `refusal` and `record`, and no removal. Its contract says *"A person ends the hold by removing the line, and nothing ages it out"* (`:24-26`). No command removes the line, so "a person" means a person who knows the path `.git/.plot/state/refused-slices.tsv`.
- **The queue holds the slice for as long as the line exists.** `whyNotReady` answers `refused` for a claimable slice with a line (`packages/domain/src/rules/queue.ts:616`), and fleetd reads the line by branch on every tick (`packages/fleet/src/server/entry/registryd-main.ts:1272-1276`). The refusing session, its desk and the branch ref can all be gone; the hold stays.
- **A person's dispatch does not touch it.** The hand-over in `plot-dispatch.sh` is a report and not a write (`skills/plot/scripts/plot-dispatch.sh:3744-3755`), and the dry run prints `would hand over <branch> → the registry` without asking the record (`:3639-3643`). So the dry run and the supervisor disagree, as the issue measured.
- The hold exists for a reason: on 2026-10-03 one refused slice went to free agents 250 times (`packages/board/CHANGELOG.md:2833`). Any release must keep that loop closed for an unattended fleet.

## Design

### Approach

- **The port gets a removal.** `RefusedSliceRecord.release(branch)` rewrites the file without the branch's line, atomically (temp file and `rename`), and answers `answered` where no line existed. The file adapter and the fixture implement it.
- **Only a person's dispatch releases.** The dispatch controller (`plot-dispatch-command.mjs` and `POST /api/dispatch`) calls `release` for each branch it hands over, before the hand-over report. `plot-dispatch.sh`'s hand-over arm calls the same bundle rather than adding shell, because `scripts/check-shell-lines.sh` ratchets the shipped shell. fleetd's auto-dispatch never releases: an unattended fleet keeps the hold, which is what closes the 2026-10-03 loop.
- **The refusal names its exit.** The dry run asks the record per branch and prints `would hand over <branch>, but the supervisor holds it: refused by <session> at <time> (<reason>); a dispatch of this slice releases it`. The tick's `held on refused` line ends with the same release command.

### Open Questions

- [ ] `[question-auto-expiry]` Does the hold also expire when the refusing session is gone or the branch ref is deleted (suggestion 2 of #3837)? Recommended: no. A refusing agent's session ends quickly in the normal case too, so expiry on a gone session reopens the 250-hand-over loop; a person's dispatch is the release, and the refusal now names it.
- [ ] `[question-unattended-dispatch]` Does a dispatch under `PLOT_UNATTENDED=1` release? Recommended: no. The release is a person's act; an unattended caller hands over and keeps the hold, and the output says so.
- [ ] `[question-release-receipt]` Does the release leave a record? Recommended: one line in fleetd's action log (`packages/fleet/src/shared/action-log.ts`) naming the branch, the removed session and the caller, so a released hold is diagnosable afterwards.

## Slices

### Release

- `bug/a-person-dispatch-releases-a-refused-slice` — `RefusedSliceRecord.release`, called by the dispatch controller and by `plot-dispatch.sh`'s hand-over for each branch a person hands over; fleetd's auto-dispatch never calls it <!-- builds: RefusedSliceRecord.release, the removal of one refused line --> <!-- tests: domain tests that fail before the fix: release removes only the named branch's line and keeps the others; release of an absent branch answers answered; a person's dispatch of a refused slice leaves no line and the next queue pass reads it ready; an auto-dispatch pass leaves the line; an unattended dispatch leaves the line --> → #3843

### Report

- `bug/the-dry-run-names-a-refused-hold` — `plot-dispatch.sh --dry-run` and the tick's `held on refused` line name who refused, when, and that a dispatch of the slice releases it <!-- builds: the refused-hold remedy sentence shared by the dry run and the tick --> <!-- tests: a dry run of a refused slice prints the hold and the release sentence and still counts the slice; the tick line for a refused slice ends with the release sentence; a slice with no line prints today's output --> → #3848

## Notes

Created on 2026-12-02 from the issue sweep of 2026-12-02, for the sprint plot-builds-axsy.
