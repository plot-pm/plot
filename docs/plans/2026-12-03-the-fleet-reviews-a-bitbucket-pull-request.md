# The fleet reviews a Bitbucket pull request

> A Bitbucket PR row carries its `base`, so fleetd reviews and fixes a Bitbucket slice PR.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:**
- **Story:**
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Started:** 2026-12-03, Jan Wloka, `bug/bitbucket-pr-rows-carry-their-base`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- On Bitbucket, the PR rows of both readers carry `base`, so fleetd's review and fixer passes act on a slice PR. A review or fixer pass that drops a row for an unread base logs the count once per pass.

<!-- Board impact: none. The board reads the same rows, which gain the field a GitHub row already carries. No plan-format, template or docs/plans change. -->

## Motivation

On 2026-12-03 Ralph Bänziger ran the Bitbucket run sheet in a Bitbucket code repository with Plot 2.40.0. The fleet built one slice to a merged PR (#77 there), and a person wrote the brief, reviewed the PR and merged it, because fleetd never started a review. The run record is `docs/bitbucket-person-run` of plan `plot-runs-in-a-bitbucket-code-repository`. The finding was checked against `origin/main` at `cf3168739` on 2026-12-03.

- **No Bitbucket PR row carries `base`.** The shell reader ends its stream with `jq -c 'del(.base)'` (`skills/plot/scripts/plot-host.sh:2216`, `bb_fold_mergeable_stream`). The in-process reader removes it too (`packages/domain/src/adapters/host/bitbucket-pr-listing.ts:297`, `const { base: _base, ...output } = folded;`). `fleetScopeRow` answers `base-unread` for a row with no `base` (`packages/domain/src/rules/fleet-scope.ts:135`), and the review and fixer passes log nothing for it. Measured: 0 of 77 rows in the run's `bitbucket.json` carried `base`, with either reader. A GitHub row carries `base` (`packages/domain/src/rules/github-pr-row.ts:49`), and the Bitbucket row projection computes it (`packages/domain/src/rules/bitbucket-pr-row.ts:51`) before both readers drop it.

## Design

### Approach

- **`base` stays on the stored row.** Both Bitbucket readers keep the `base` the row projection computes, so a Bitbucket row has the shape a GitHub row has. The shell reader and the in-process listing are a declared duplicate (`packages/domain/corpus/bitbucket-pr-listing.corpus.test.ts`, `bitbucket-pr-listing-jenkins.corpus.test.ts`): both sides change in one slice, and the fixtures are re-recorded with `corpus/record-bitbucket-pr-listing.mjs`, never edited to pass.
- **A dropped row is logged.** The review and fixer passes log one line per pass with the count of rows dropped as `base-unread`, so a missing field is visible in `fleetd.log`.

### Open Questions

- [ ] `[question-base-reason]` Did dropping `base` serve a reader that compares the Bitbucket row with an older row shape? `git log -S'del(.base)'` names `762022739` (Merge-tree reading, #2207), which added `base` for the mergeable fold only. Recommended: no other reader needs the field absent; the slice confirms this and states it in its commit message.
- [ ] `[question-index-version]` Do stored Bitbucket rows without `base` get re-read at once? Recommended: bump `PR_INDEX_VERSION`, so a stored index reads as another version and the next pass makes a full read; otherwise the rows wait for the 24 h full read (`PR_FULL_READ_MS`).

## Slices

### Base

- `bug/bitbucket-pr-rows-carry-their-base` — both Bitbucket PR readers keep `base` on every row (`plot-host.sh` `bb_fold_mergeable_stream`, `bitbucket-pr-listing.ts` `project`), the corpus fixtures are re-recorded, and the review and fixer passes log the count of rows dropped as `base-unread` once per pass <!-- builds: the base field on a Bitbucket PR row --> <!-- tests: the Bitbucket listing corpus tests pass against re-recorded fixtures with base on every row on both sides; a contract test of plot-host.sh pr-list --rich over a stubbed bb prints base; fleetScopeRow answers in-scope for a Bitbucket slice row into the default branch; a review pass over a row with no base logs one base-unread line --> → #3864

## Notes

Created on 2026-12-03 from the first person's Bitbucket run of 2026-12-03 (Ralph Bänziger, Plot 2.40.0). The intended sprint is `plot-builds-axsy`, which ends 2026-12-12; this plan is not yet in its sprint file.

Together with plan `a-bitbucket-run-reads-what-the-repository-has`, this plan replaces the slice `bug/fixes-from-the-bitbucket-run` of plan `plot-runs-in-a-bitbucket-code-repository`, which was a placeholder for the fixes the run would name. That plan's file is left unchanged here, because its run record is written on `docs/bitbucket-person-run`. The two plans share no code, so the fleet builds them in parallel.

Proposed MoSCoW tier: `bug/bitbucket-pr-rows-carry-their-base` is Must. Without `base`, fleetd never reviews or fixes a Bitbucket PR, so the unattended loop stops at every slice PR.
