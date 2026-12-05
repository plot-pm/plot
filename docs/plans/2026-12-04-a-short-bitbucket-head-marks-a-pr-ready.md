# A short Bitbucket head marks a PR ready

> The agent loop marks a draft slice PR ready on Bitbucket, where the host reports the PR head as a 12-character hash.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2701
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/a-short-bitbucket-head-marks-a-pr-ready`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- A draft slice PR on Bitbucket leaves draft once its checks are green, as it does on GitHub: the ready rule compares the host's short head with the agent's last push by prefix.

<!-- Board impact: none. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- `packages/domain/src/rules/mark-ready.ts:38-39` requires `readings.headSha === readings.lastPushSha`, unchanged since `a278fce10` (#2587).
- `lastPushSha` is the full 40-character sha. Bitbucket's head is `source.commit.hash`, the abbreviated hash (`bitbucket-pr-reading.ts:95`), passed as `headSha` by `packages/domain/src/workflows/agent-loop.ts:514-519`. The two never compare equal, so no Bitbucket draft slice PR leaves draft.
- `rules/same-commit.ts:26` (`sameCommit`) prefix-matches with a 7-character floor, and `workflows/merge.ts:31` already uses it for the same comparison.
- `packages/domain/test/mark-ready.test.ts:11-12` uses one `SHA` for both sides, so no test has a short head.

## Design

### Approach

- `markReadyDecision` compares with `sameCommit(readings.headSha, readings.lastPushSha)` and keeps its `!== undefined` guard.

### Open Questions

None.

## Slices

### Ready on a short head

- `bug/a-short-bitbucket-head-marks-a-pr-ready` — `markReadyDecision` compares the PR head with the last push through `sameCommit` <!-- tests: mark-ready.test.ts cases that fail before the fix: a 12-character head that prefixes the 40-character push answers true; a 12-character head that is not a prefix answers false; a 6-character head answers false --> → #3883

## Notes

Created on 2026-12-04 from the Should items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should, the tier of #2701 in the sprint. One small slice; it fits before 2026-12-12.

**Scope:** #2701 holds one MEDIUM and three LOW findings on PR #2587. Only the MEDIUM is planned. The LOW findings (no `worker-loop` plumbing test, the duplicate `MarkReadyReadings` name, the hardcoded worker state) are left on the issue.
