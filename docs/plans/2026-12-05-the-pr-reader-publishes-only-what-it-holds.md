# The PR reader publishes only what it holds

> A PR pass that lost the reader lock before its write publishes no reader state, and fleetd's merged-set read asks the plain listing once its delta base is an hour old, so a merge GitHub search missed is seen within the hour instead of 24 h.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2724, #2739
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- A PR reader that loses the reader lock during a pass no longer overwrites the new holder's published reader state.
- On GitHub, fleetd's merged set includes a merged PR that the search index missed within one hour, instead of after the next daily full read.

<!-- Board impact: none visible; the board reads the reader state and the merged set as before. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- **A pass that lost the lock still publishes.** `fleetPrs` (`packages/fleet/src/shared/fleet-clock.ts:303-336`) runs `refreshPrs` with a `fenceFold` that skips the store write when another process took the lock, and then calls `writeReaderState` (`:324-332`) with no second holder check. The old holder overwrites the new holder's published state, and a new holder whose `prAt` is still null can adopt that state on its next beat (`:315-317`) (#2724).
- **#2724's first MEDIUM is fixed.** The heartbeat is now published on every beat whose election answered, before the `held` return and the gate (`:312`), and CLAUDE.md states that the reader state is published by a pass that holds the lock and passes the gate.
- **A missed merge waits for the daily read.** `mergedSetWindowFor` (`packages/domain/src/rules/known-pr.ts:221-228`) answers `delta` for any complete, watermarked store with no age question, and the delta asks `updated:>` the watermark minus `MERGED_DELTA_OVERLAP_MS`, 60 s (`:173`). GitHub's search index updates late. A merged PR that the store's delta missed, with `updatedAt` more than 60 s below the next watermark, is never asked again until the daily full read (`PR_FULL_READ_MS`, 24 h). Until then a slice waiting on that branch reads it as not merged and holds (#2739).

## Design

### Approach

- **The fence decides the publish.** `refreshPrs` reports whether its fence refused. `fleetPrs` writes the reader state only where the fence did not refuse, or where no write was attempted and a holder check right before the publish still answers this process.
- **The merged set has an age bound.** `mergedSetWindowFor` takes the time of the last plain listing and `now`, and answers `full` where that listing is older than `MERGED_SET_WHOLE_MAX_MS`, proposed 1 hour. fleetd's tick records the time of each plain listing it asks. A plain listing of the newest 500 merged PRs costs one call per hour.

### Open Questions

- [ ] `[question-whole-age]` Is one hour the right bound for the plain merged listing? Recommended: one hour. It costs one extra call per hour against a 5000-per-hour GitHub budget, and a slice waits at most an hour for a merge search missed. A measured search-index delay would replace the guess.

## Slices

### Publish fence

- `bug/a-pr-pass-that-lost-the-lock-publishes-nothing` — `fleetPrs` writes the reader state only where the pass still held the lock at its write <!-- tests: fleet-clock tests that fail before the fix: a pass whose fenceFold answers false leaves the reader-state file as the new holder wrote it; a pass that holds the lock still publishes on a gate-open beat -->

### Merged-set age

- `bug/the-merged-set-asks-the-plain-listing-hourly` — `mergedSetWindowFor` answers `full` when the last plain merged listing is older than one hour, and fleetd records when it asked one <!-- builds: MERGED_SET_WHOLE_MAX_MS, the age bound of the merged-set delta --> <!-- tests: known-pr domain tests that fail before the fix: a complete store with a plain listing 61 minutes old answers full, one 59 minutes old answers delta; a registryd tick test: a merged row absent from the delta appears in the merged set after the hourly plain listing -->

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, both slices, the triage's tier. The two slices touch different files and do not depend on each other. The merged-set slice is GitHub-only in effect: on Bitbucket the same window applies, and the age bound costs one call per hour there too.

**Scope:** #2724's LOW findings (adoption on every beat until the first read, unreported publish failures, a typo) and #2739's LOW findings (the `prIndexRows` comment, the `prList` doc, untested `whole(delta)` branches) stay on the issues.
