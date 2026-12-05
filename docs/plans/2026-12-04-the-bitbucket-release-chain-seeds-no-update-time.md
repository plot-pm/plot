# The Bitbucket release chain seeds no update time

> On Bitbucket, the release chain's first hop starts with no merge time, because the plan PR's `updated_on` is not a merge time.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2687
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/the-bitbucket-first-hop-seeds-no-update-time`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- On a Bitbucket repository, the release chain no longer reads the plan PR's `updated_on` as its merge time, so a comment on a merged plan PR no longer turns a resolved release hop into `dead-end`, or an honest `ambiguous` into a wrong `shipped <tag>`.

<!-- Board impact: the plan card's release reading on Bitbucket can read shipped or ambiguous where it read dead-end. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- `bitbucket-pr-reading.ts:100` sets `mergedAt: pr.state === 'MERGED' ? (pr.updated_on ?? '') : ''` (from `62e33abe3`, #2686). Its own note at `:59-64` says `updated_on` moves after the merge. Bitbucket gives no merge time: every arm of `plot-host.sh` reads `.updated_on` (`:4110`, `:4610` "The endpoint has no `merged_on`", `:4744`), and `BB_LIST_FIELDS` (`:1242`) asks for no merge-commit date.
- `packages/board/src/server/entry/release-chain.ts:170` carries that value onto the plan PR, and `release-chain-walk.ts:78` seeds the first hop with `planCommit: { commit, mergedAt: input.mergedAt, ... }`.
- `pickReleaseHop` (`packages/domain/src/rules/release-chain.ts:155-160`) keeps only candidates with `timeOf(c.mergedAt) >= after`. The walk runs only when the plan's merge commit is missing from the clone, so every first-hop candidate has unknown containment and the time alone decides. A later comment on the plan PR drops the true carrier.

## Design

### Approach

- `walkReleaseChain` seeds the first hop's `mergedAt` with `''` where the backend is `bitbucket`. It reads the backend from `ports.host.backend()`, which it already calls in `subjectReadingOf`. GitHub keeps the real `merged_at`. Hops 2 and later are unchanged; their `updated_on` ceiling is documented in `pickReleaseHop`.

### Open Questions

- [ ] `[question-later-hops]` Should hops 2 and later also drop `updated_on` on Bitbucket? Recommended: no. Without any time, every later hop with two candidates refuses as `ambiguous`; the ceiling is documented, and #2687 names only the first hop.

## Slices

### First hop

- `bug/the-bitbucket-first-hop-seeds-no-update-time` — `walkReleaseChain` seeds the first hop with no merge time on a Bitbucket backend <!-- tests: board unit tests in release-chain.test.ts that fail before the fix: prSource bb, the plan PR's mergedAt later than the one unknown-containment candidate's, resolves the hop instead of dead-end; with two such candidates refuses ambiguous; a GitHub plan PR keeps its merged_at floor and still filters an earlier candidate --> → #3887

## Notes

Created on 2026-12-04 from the Should items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should, the tier of #2687 in the sprint. One small slice; it fits before 2026-12-12.

**Scope:** #2687 holds one MEDIUM and several LOW findings on PR #2686, re-reviewed on four heads. Only the MEDIUM is planned, as the sprint item names. The LOW findings (comments, test names, the paging loop's cap) are left on the issue.
