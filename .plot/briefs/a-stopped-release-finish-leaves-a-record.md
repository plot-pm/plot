## Implementation brief — a-stopped-release-leaves-a-record (slice: Finish record)

- **Plan (canonical):** `docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md` on `main`
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/a-stopped-release-finish-leaves-a-record` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 1 of 3. `bug/a-board-restart-frees-a-plan-release` and `docs/the-release-skills-name-what-the-code-says` touch other files and do not wait on this slice.

### What to build

Issue #3853. Release PR #3825 merged through the passkey on 2026-12-02, and the finish booked none of the seven Delivered plans of `plot-builds-axsy`. A person booked each by hand on 2026-12-03. Nothing says why: `startFinish` (`packages/board/src/server/passkey.ts`) runs `finishRelease` fire-and-forget after the 200 answer and writes only to `plot-release-approve-<pr>.log` on the approving machine. `finishReleaseOfPr` (`packages/board/src/server/entry/release-finish.ts`) calls `recordedOutcome` only after it has read the version, so `unaskable`, `default-branch-unfetched` and `version-unread` return with no record, and the `catch` in `startFinish` writes only the log line `finish failed: …`.

1. **PR-keyed record.** The record store (`ReleaseFinishRecordStore`, `ports/release-finish-record.ts`; file adapter `adapters/release-finish-record/release-finish-record-file.ts`; entity `entities/release-finish-record.ts`) is keyed by `vN.N.N` only, and `validVersion` gates the file name. Add a key `pr-<n>` beside it, stored at `.plot/state/release-finish/pr-<n>.json`. The entity's `version` field stays the tag spelling for a version record; decide how a PR record carries its key (a separate field or a widened key type) and keep `RELEASE_FINISH_RECORD_VERSION` and `decodeReleaseFinishRecord` strict. A file that is not one this Plot knows still reads as `null`.
2. **Early refusals.** In `finishReleaseOfPr`, the three refusals before the version read write the PR-keyed record through `recordedOutcome` (or a sibling that takes the key). Refusals after the version read keep the version key, as today. `finishReleaseVersion` is unchanged: it always has a version.
3. **A throw.** `startFinish` turns a thrown error into a record: `outcome: refused`, `reason: finish-threw`, the message as detail. Keep the log line. The record write inside the `catch` must not throw out of it.
4. **The row.** `lastFinishFor` in `packages/board/src/server/release-unbooked-reading.ts` reads the version record first and, where none reads, the PR record of the release PR that version came from. Work out how the reading names that PR (the `changeset-release/` PR whose merge commit the tag resolves to) and say in the PR what you chose. A PR record is shown only where no version record exists.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Record the refusals; do not move the booking.** The finish is already idempotent (`already-released`), and the unbooked row is derived from git (`releaseUnbooked`), so every machine already shows that a release owes plans. This slice adds only the reason. Nothing reads a record to decide anything (`ports/release-finish-record.ts` says so); keep it that way.

**The reason stays local.** #3853 asks for the record on every machine. The store lives under the clone's `.plot/state/`, which another machine does not read. The plan keeps it local (`[question-other-machines]`) and files a separate issue if an operator needs more. Do not add a git-side or host-side record here.

**A PR record never replaces a version record.** The version record is newer by construction, since it exists only after the version read (`[question-pr-key]`). The row prefers it.

**No new log.** `plot-release-approve-<pr>.log` stays as it is.

**Absent is not false.** A record that does not read, a failed read and an unreadable PR number all show no last finish. They never show *no refusal happened*. Keep the `.catch(() => ({ ok: false }))` shape `lastFinishFor` already has.

### Done when

The plan's `## Done when` and the slice's `tests:` comment are the specification: unit tests that fail before the fix.

- Each of `unaskable`, `default-branch-unfetched` and `version-unread` writes a `refused` record keyed by the PR, with that reason. A test that only checks the return value passes without the write, so assert the record store's contents.
- A throwing finish writes `finish-threw` with the message. Drive it through `startFinish` with a `finishContext` whose port throws, not through `finishRelease`, which has no `catch`.
- A booked finish still writes the version record and no PR record. It catches a write moved ahead of the version read.
- `release-unbooked-reading` shows the PR record's reason where no version record exists, and the version record where both exist. It catches a row that prefers the PR record or reads only one key.
- The PR key refuses a path: `pr-../x`, `pr-`, `pr-1e3` read as no record and refuse a write. It catches a key that reaches the file name unchecked.
- A failed record write is named through `warn` and changes no outcome, for both keys.

Plus: tests that run a built bundle need `pnpm build:board` first, and the generated bundle is restored before push (`scripts/check-no-bundle-diff.sh`). Add a changeset: description first, `bumps:` block last, with `plan: docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay. Write new functions as arrows; domain TSDoc states what an export does, its parameters, its return and how it fails, not the history of the decision.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. It records `→ #<number>` in the plan's `## Slices` line for this branch. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the `ReleaseFinishRecordStore` port, its file adapter and entity, `finishReleaseOfPr`, `startFinish` in `passkey.ts`, `release-unbooked-reading.ts` and their tests (`release-finish-record.test.ts`, `ask-release-finish.test.ts`, `release-unbooked-reading.test.ts`, `unbooked-release-last-finish.test.ts`). If the row's text changes, `UnbookedRelease.tsx` and `app/lib/release-finish.ts` change with it; the domain decides the wording.

Do not edit `packages/board/src/server/release.ts` or its tests (`bug/a-board-restart-frees-a-plan-release`), or `skills/plot-release/SKILL.md`, `skills/plot-deliver/SKILL.md` and `plot-issue-status.sh` (`docs/the-release-skills-name-what-the-code-says`). Neither of those branches is claimed at brief time.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
