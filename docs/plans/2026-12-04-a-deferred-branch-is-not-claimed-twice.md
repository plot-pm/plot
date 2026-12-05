# A deferred branch is not claimed twice

> The board shows no "claimed twice" for a branch that one plan has deferred and another plan holds live.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3730
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/a-deferred-branch-is-not-claimed-twice`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- A branch line marked deferred in one plan, such as `<!-- deferred: moved to plan … -->`, no longer counts as a claim, so the board stops showing "claimed twice" for a slice handed from one plan to another.

<!-- Board impact: the stuck state `double-claimed` and its "claimed twice" wording no longer appear for a deferred line. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- `doubleClaimedBranches` (`packages/domain/src/rules/pulse.ts:90-105`) adds every plan that names a branch and never reads `branch.deferred`. `sliceReadings` in the same file does (`:70`), and so does `deliverablePlans` (`:245`).
- The result feeds `packages/board/src/server/fleet.ts:7283` and `:7864` (`claimedBy`), `packages/board/src/server/stuck.ts:217-221` (`state: 'double-claimed'`) and the wording "claimed twice" in `packages/board/src/app/lib/agent-rows/stuck.ts:141`.
- The issue proposes sharing `branchGivenUpBy` (`packages/domain/src/rules/branch-given-up.ts:40-52`). That rule answers `null` where any Active plan holds the branch live, so for this case it says "not given up" and does not fit. The deferred flag is the right reading.

## Design

### Approach

- `doubleClaimedBranches` skips a branch entry whose `deferred` flag is set. Two plans that both hold the branch live still report a double claim.

### Open Questions

None.

## Slices

### Deferred lines

- `bug/a-deferred-branch-is-not-claimed-twice` — `doubleClaimedBranches` skips a deferred branch entry <!-- tests: pulse.test.ts cases: plan A holds feature/x deferred and plan B holds it live gives no entry (fails before the fix); both live still names both plans; both deferred gives no entry; stuck-display.test.ts shows no claimed twice for the deferred case --> → #3885

## Notes

Created on 2026-12-04 from the Could items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, the tier of #3730 in the sprint. One small slice; it fits before 2026-12-12.
