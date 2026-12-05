# A stopped release leaves a record

> A release finish that refuses or throws after the passkey merge writes a release-finish record with its reason, a board restart during a plan release no longer blocks that plan with `already-running`, and the release and deliver skills name the states and outputs the code produces.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3853, #2873, #2890, #2593
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Started:** 2026-12-03, Jan Wloka, `bug/a-stopped-release-finish-leaves-a-record`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-board-restart-frees-a-plan-release`
- **Started:** 2026-12-04, Jan Wloka, `docs/the-release-skills-name-what-the-code-says`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- A release finish that stops after the passkey merge, before it reads the version or by a thrown error, writes a release-finish record with `outcome: refused` and the reason, and the Delivery tab's unbooked-release row shows it.
- A plan release whose board restarted mid-run reads `failed` instead of `running`, so the next `POST /api/release` for that plan starts.
- `/plot-release` and `/plot-deliver` name the `unknown` release state, the POST's own answer, the `already` and `unreachable` tracker words, and what the no-board command prints.

<!-- Board impact: the unbooked-release row shows a refusal record it could not show before; `GET /api/release/<slug>` answers `failed` for a dead run. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `75aeb0d61` on 2026-12-03.

- **#3853, the 2.40.0 finish.** Release PR #3825 merged through the passkey on 2026-12-02, and the finish booked none of the seven Delivered plans of `plot-builds-axsy`. A person booked each by hand on 2026-12-03 (`ddf649ad7` to `7ba7df357`). `startFinish` (`packages/board/src/server/passkey.ts:345-358`) runs `finishRelease` fire-and-forget after the 200 answer and writes only to `plot-release-approve-<pr>.log` under the approving board's desk root. `finishReleaseOfPr` (`packages/board/src/server/entry/release-finish.ts:222-254`) records an outcome only after it has read the version: `unaskable`, `default-branch-unfetched` and `version-unread` return before `recordedOutcome` and write no record (`:205-208` says so), and the `catch` in `startFinish` writes only the log line `finish failed: …`.
- **#2873, a stale `running`.** `releaseStatus` (`packages/board/src/server/release.ts:90-99`) reads a log with no state file as `running`. The state file is written only by the board's `onExit`, and the script runs detached, so a board that restarts mid-release never writes it. `handleRelease` then answers 409 `already-running` for that slug on every later POST (`release.ts:165-174`), and only deleting the log by hand clears it. `markBoardRun` and `readRunState` (`packages/fleet/src/shared/board-run.ts:169`, `:401`) already turn a dead board's run into `STOPPED_RECORD` for the interrogate route.
- **#2890, `/plot-release` step 3.** `skills/plot-release/SKILL.md:507-536` names three GET states and not `unknown`, never reads the POST's own status, has no bound on the poll, shows an example line (`a release for other-plan is already running`) that only the POST's 409 carries, says a failure prints "a `Refused` message", and gives the wrong reason for "back-to-back calls are safe".
- **#2593, the tracker words.** The `tracker=` table in `skills/plot-deliver/SKILL.md:462-471` has no `already` or `unreachable` row, `:475` says `plan-state=` takes the same values as `tracker=`, and the header of `skills/plot/scripts/plot-issue-status.sh:3-6` lists the old output words.

## Design

### Approach

- **Every finish outcome reaches the record store.** The three refusals before the version read and a thrown error get a record too. A refusal with no version is keyed by the PR: the store gains a key `pr-<n>` beside `vN.N.N`, and the unbooked row reads the version record first and the PR record of the release PR that version came from second. `startFinish` turns a throw into `outcome: refused`, `reason: finish-threw`, with the message as detail. The log stays as it is.
- **A release run reads its process, not only its files.** `handleRelease` records the run through `markBoardRun` and `releaseStatus` reads it through `readRunState`, as `interrogate.ts` does. A run whose board is gone reads `failed` with the stopped-record message, and the guard lets the next POST start. The per-slug and version-loop tests are rewritten as #2873 describes: two slugs at once, no 5 s silent timeout, a readable failure where the job never settles.
- **The docs follow the code.** One docs slice edits both skills and the script header. It states that `unreachable` means no offered transition reaches the wanted status, which covers a status the workflow lacks, and does not claim the status exists.

### Open Questions

- [ ] `[question-other-machines]` #3853 asks for the record "on every machine that reads the repository's state". The record store lives under the clone's `.plot/state/`, which another machine does not read. The unbooked-release row is derived from git (`releaseUnbooked`, `packages/domain/src/rules/release-unbooked.ts`), so every machine already shows that a release owes bookings, with the Book as Released action; only the reason is local. Recommended: keep the reason local in this plan and file a separate issue if an operator needs the reason on a second machine.
- [ ] `[question-pr-key]` Does the PR-keyed record replace the version record when both exist? Recommended: no. The version record is newer by construction, because it can only be written after the version reads; the row shows the PR record only where no version record exists.

## Slices

### Finish record

- `bug/a-stopped-release-finish-leaves-a-record` — `finishReleaseOfPr` records `unaskable`, `default-branch-unfetched` and `version-unread` under a PR key, `startFinish` records a throw as `finish-threw`, and the unbooked-release row shows the PR record where no version record exists <!-- builds: a PR-keyed release-finish record --> <!-- tests: unit tests that fail before the fix: each of the three early refusals writes a refused record keyed by the PR; a throwing finish writes `finish-threw` with the message; a booked finish writes the version record as today; release-unbooked-reading shows the PR record's reason and prefers a version record --> → #3863

### Release run

- `bug/a-board-restart-frees-a-plan-release` — `handleRelease` marks the run with `markBoardRun` and `releaseStatus` reads `readRunState`, so a run whose board died reads `failed` and the next POST starts <!-- tests: board tests that fail before the fix: a log with a dead board's running marker reads failed and a POST answers 202; a live run still answers 409; two different slugs run at once; the version loop fails with a message instead of a silent 5 s timeout --> → #3868

### Release docs

- `docs/the-release-skills-name-what-the-code-says` — `skills/plot-release/SKILL.md` step 3 reads the POST status first, treats `unknown` as a failure, bounds the poll and fixes the example and the back-to-back paragraph; `skills/plot-deliver/SKILL.md` and the `plot-issue-status.sh` header list `already` and `unreachable` <!-- tests: `pnpm test` parses every skill; `./scripts/check-*.sh` pass --> → #3874

## Notes

Created on 2026-12-03 from the backlog triage of 2026-12-03 (P1). No sprint exists yet for the next round, so `Sprint:` stays empty.

**Proposed MoSCoW tier for the next sprint:** `Finish record` Must, because the 2.40.0 finish booked none of seven plans and nothing said why. `Release run` Should, because a stale `running` blocks one plan until a person deletes a log, and it has not been reported in practice. `Release docs` Could, because the docs mislead an agent but no lifecycle action fails from them.

**Reshaped after checking main:**

- #3853: the issue expects the reason "on every machine". The unbooked-release row already reaches every machine from git; this plan adds the missing reason where the finish ran, and leaves the cross-machine reason to `[question-other-machines]`. The refusal that stopped the 2.40.0 finish is still unknown, because its log is on the approving machine.
- #2593: the MEDIUM "an unknown word reads as `written`" is fixed on main: `tracker-jira.ts:290-296` matches `written` exactly and fails any other word. Only the docs findings remain in this plan. The LOW "two `ReleaseSkipReason` members are never produced" (`packages/domain/src/rules/issue-status.ts:104`) is still true and is left out, because it changes no output.
- #2890: all four findings hold at `skills/plot-release/SKILL.md:507-536`.
