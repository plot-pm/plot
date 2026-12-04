## Implementation brief — a-short-bitbucket-head-marks-a-pr-ready

- **Plan (canonical):** docs/plans/2026-12-04-a-short-bitbucket-head-marks-a-pr-ready.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-short-bitbucket-head-marks-a-pr-ready` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review, `Auto-review` on)

One slice, nothing above it, no `waits:` line.

### What to build

No draft slice PR on Bitbucket leaves draft. `markReadyDecision` (`packages/domain/src/rules/mark-ready.ts:38-39`) requires `readings.headSha === readings.lastPushSha`. `lastPushSha` is the full 40-character sha. Bitbucket reports the PR head as the abbreviated `source.commit.hash` (12 characters, `bitbucket-pr-reading.ts:95`), which `workflows/agent-loop.ts:514-519` passes as `headSha`. The two never compare equal, so the rule answers `false` for every Bitbucket PR.

Change the comparison to `sameCommit(readings.headSha, readings.lastPushSha)` and keep the `readings.headSha !== undefined` guard in front of it, so the call narrows the type and a missing head still answers `false`. `sameCommit` is in `rules/same-commit.ts`.

### Settled decisions — do not re-derive them

**Reuse `sameCommit`; write no new prefix comparison.** `sameCommit` prefix-matches in either direction, ignores case and has a 7-character floor. `workflows/merge.ts:31` already uses it for the same head-versus-push comparison. A second prefix helper would be a second implementation free to drift.

**Keep the default 7-character floor.** The plan sets no other floor. A 6-character head answers `false` (below the floor). Do not raise the floor to 12: a host may legitimately report a shorter head, and the caller's floor is the caller's choice.

**A non-hex head answers `false`.** `sameCommit` returns `false` for any string that is not hex of at least the floor length. The existing test `headSha: 'moved-on'` therefore still passes for the right reason.

**Absent is not a match.** Keep the `!== undefined` guard. A head that could not be read must never compare equal to anything (the invariant in the `headSha` TSDoc).

**Out of scope:** the LOW findings on #2701 (no `worker-loop` plumbing test, the duplicate `MarkReadyReadings` name, the hardcoded worker state) stay on the issue. Do not touch them.

### Done when

The plan's slice line is the specification. The tests live in `packages/domain/test/mark-ready.test.ts`, which today uses one `SHA = 'abc1234'` for both sides, so no case has a short head. Add these cases; each fails before the fix:

- a 12-character head that prefixes a 40-character `lastPushSha` answers `true` — catches the Bitbucket bug itself;
- a 12-character head that is not a prefix of the 40-character push answers `false` — catches a fix that drops the comparison or matches on length only;
- a 6-character head that does prefix the push answers `false` — catches a fix that bypasses the `sameCommit` floor.

Use full 40-character hex for `lastPushSha` in these cases. Keep the existing cases passing, including the missing-head case if one exists.

Plus: update the TSDoc of `markReadyDecision` to say the head matches the last push by `sameCommit`'s prefix rule, in factual terms with no history. Add a changeset (package `plot`, patch; description first, `bumps:` block last if any skill is named — none is needed here). Do not edit versions by hand. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply. Do not commit a rebuilt board bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), which records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists. Commit message prefix: `plot: <description>`.

### Scope guard

This branch owns `packages/domain/src/rules/mark-ready.ts`, `packages/domain/test/mark-ready.test.ts` and one changeset file. Nothing else. The plan has no other slice, so no sibling branch collides. If you find something the plan did not anticipate, report it rather than improvising outside scope.
