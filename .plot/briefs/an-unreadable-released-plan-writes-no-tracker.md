## Implementation brief — an-unreadable-released-plan-writes-no-tracker (slice: Skip)

- **Plan (canonical):** docs/plans/2026-12-07-an-unreadable-released-plan-writes-no-tracker.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3968 merged
- **Branch:** `bug/an-unreadable-released-plan-writes-no-tracker` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (Review: pr)

One slice, nothing waits on it and it waits on nothing.

### What to build

Issue #2589. In `tellTrackerAbout` (`packages/board/src/server/entry/release-tracker.ts`), a booked plan whose own `plot-plan-meta.sh` line does not parse gives `releasedRecord === null`. Today the code then sets `decisions` and `skipFlags` empty, prints "every issue this release names stays open", and still calls `plot-issue-status.sh` and `plot-plan-state.sh` with no `--skip-issue`. Each script re-reads the plan itself, so where its own read succeeds it writes every issue the plan names, shared issues included, and the summary reads `closed=0 left-open=0`. The log states the opposite of what happens.

Add a pure rule `releaseTrackerPlan(releasedRecord, unfinishedIssues)` in `packages/domain/src/rules/issue-status.ts`. It answers `{ run: false, reason: 'unreadable' }` for a `null` record and `{ run: true, decisions, skipFlags }` otherwise. `releaseIssueDecisions` keeps its signature. `tellTrackerAbout` calls the rule after the meta read. On `run: false` it prints `tracker: skipped — could not read the released plan's issues`, pushes `unreadable` to `perPlan`, makes no `scripts.awaited` call for that plan, and continues with the next booked plan. The plan is the source; this brief is orientation.

### Settled decisions — do not re-derive

- **Decision lives in the domain, the entry follows it.** Layering rule: no decision in the controller. A fix that only wraps the two `awaited` calls in `if (releasedRecord !== null)` passes the main test and leaves the rule untestable without the entry.
- **Remove the `releasedRecord === null` log line** ("every issue this release names stays open"). It described a write that still happened; the new skip line replaces it. Keep the `unfinishedIssues === 'unreadable'` (sibling read) line: that case is a different read and #2374 already handles it.
- **The count is one `unreadable` outcome per plan, not one per issue.** The plan's issues are unknown, so none can be counted. `releaseIssueSummary` then reads `left-open=1 (unreadable=1)` instead of `closed=0 left-open=0`. Push that outcome into `outcomes` before `continue`.
- **`perPlan` word is `unreadable`** (the plan's open question, recommended answer): the same word the sibling read uses, so `tracker=` shows one word for one cause.
- **Exit code unchanged.** A tracker outcome never sets the caller's exit code (`release-tracker.ts:49-52`).
- **Absent is not false.** This is the same class as #2374: a failed read must not read as an empty set. Do not default `releasedIssues` to `[]` anywhere on the new path.
- **The `finally` block must still unlink the temp copy** when the plan is skipped; `continue` inside the `try` keeps that.
- Callers `deliver.ts:1050` and `release-finish.ts:481` need no change.

### Done when

The plan's slice test line is the specification:

- `packages/board/test/unit/release-tracker-unreadable.test.ts`, written failing first: a fake `scripts.planMeta` answers a failed read for the booked plan. Assert that `scripts.awaited` is never called with `plot-issue-status.sh` or `plot-plan-state.sh`, that the output names the skip, and that the summary reads one `unreadable`. This catches the naive fix that prints the new line and still calls the scripts.
- In the same test, a second booked plan in the same run still gets both calls. This catches a `return` or `throw` in place of `continue`.
- `packages/domain/test/issue-status.test.ts` covers `releaseTrackerPlan` for a null record, an unreadable sibling read and a readable record.
- Docs: `skills/plot-release/SKILL.md` step 2's tracker paragraph (around line 498) gains one sentence that an unreadable released plan writes no tracker and counts as `unreadable`. `skills/plot-deliver/SKILL.md` needs no change.
- Add a changeset (description first, `bumps:` block last), for example `plot-release: patch`, and add `plan:` naming the plan file.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Do not commit a rebuilt generated bundle. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay. In the domain package write arrow functions and factual TSDoc only.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/entry/release-tracker.ts`, `packages/domain/src/rules/issue-status.ts`, their two test files, the one paragraph in `skills/plot-release/SKILL.md`, and the changeset. Other slices in flight were not checked for these paths; if a merge conflict appears in `release-tracker.ts`, report it. If you find something the plan did not anticipate, report it rather than improvising outside scope.
