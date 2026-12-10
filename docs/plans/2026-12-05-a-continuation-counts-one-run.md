# A continuation counts one run

> A continuation that writes a new desk manifest counts as one run against `Slice max runs`, not two, so a write-path desk gets its full run budget.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2512
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-continuation-counts-one-run`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- A continuation on a desk with no manifest counts as one run against `Slice max runs`. Before, the manifest was written with one run and the worker loop added a second for the same run, so such a desk stopped one run early (11 of 12 by default).

<!-- Board impact: none. The manifest's sliceRuns count changes by one for a write-path desk; no plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- The write path of a continuation (`packages/fleet/src/shared/continuation.ts:1139-1150`) writes a new desk manifest with `sliceRuns: 1`. The comment there says the field would otherwise "read as `0` forever".
- The started `Worker command` in this repository is `plot-worker-loop.sh`, which runs `board/plot-worker-loop.mjs`. Before every run it calls `raiseSliceRuns` (`packages/fleet/src/server/entry/worker-loop.ts:580`, called at `:1784` in `runPrompt`), so the loop already counts the continuation's run. The manifest goes from 1 to 2 for one run.
- The field's own TSDoc (`packages/fleet/src/shared/manifest-stamp.ts:414-425`) repeats the premise. The review of #2511 found it false for a loop-based `Worker command`.
- With the default `Slice max runs` of 12, a write-path desk gets 11 runs. On an unattended fleet that is one less attempt before a slice stops for a person.

## Design

### Approach

- The write path writes no seed: `sliceRuns` becomes optional on `DeskManifestFields`, and the write path leaves it absent, which `sliceRunsOf` and `sliceRunsFromManifest` read as 0. The loop's `raiseSliceRuns` counts the run, as it does on the stamp path.
- The comments at `continuation.ts:1144-1147` and `manifest-stamp.ts:414-425` state the current rule: the loop counts every run it starts.
- A test covers the write path with a spawned command that raises the count the way the loop does, so the board test whose `Worker command` is `true` no longer stands alone.

### Open Questions

- [ ] `[question-non-loop-command]` A `Worker command` that is not the loop never raises the count on either path. Should a continuation count its own run for such a command? Recommended: no, for this plan. `Slice max runs` is the loop's budget, and both paths then agree at 0.

## Slices

### Run count

- `bug/a-continuation-counts-one-run` — the write path of a continuation writes no `sliceRuns` seed, and the loop's `raiseSliceRuns` counts the run <!-- tests: a fleet test that fails before the fix: a write-path continuation whose spawned command calls raiseSliceRuns on the manifest file leaves sliceRuns at 1, not 2; the stamp path from N still reads N+1 after one run; manifest-stamp tests accept an absent sliceRuns --> → #3913

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. An unattended slice loses one of its runs; it does not fail. One slice; it fits the week.

**Scope:** #2512 holds one MEDIUM and two LOW findings on PR #2511. Only the MEDIUM is planned. The two LOW findings (the `dollarsOr` doc comment on the wrong declaration, the second export of `DollarsReading`) stay on the issue; `continuation.ts` line numbers have moved since the review (the seed is now at `:1148`).
