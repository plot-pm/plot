# The board reads fleetd's listing

> fleetd holds the PR listing in memory only, so the board's scan and the shell scans list the open PRs again, which costs about two Bitbucket requests per tracked branch per scan; fleetd persists the listing, the readers take it before the host, and one open listing per pass serves both fleetd readers.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #4100
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-10, jwloka, plan-PR #4103 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/the-board-reads-fleetds-listing`
- **Started:** 2026-12-10, Jan Wloka, `bug/one-open-listing-per-fleetd-pass`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- fleetd writes its carried listing to `.plot/state/index/scan-listing.json` after each host read it adopts. The file holds a version, the backend word, the read's `at`, the listing's rows, the `.list-complete` licence and the time of the last full read.
- The board's scan and the shell scans read the file before they ask the host. A missing, unparseable or other-version file, a file for another backend, an incomplete listing and a file older than its bound each mean ask the host, as today.
- fleetd asks one `pr-list --state open --rich` per pass, and the scan and the PR pass's pending and review re-ask share its answer.
- The comment on `listingHeld` in `fleet.ts` states that both backends set it.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The board's scan note reports a file-served listing with its age, and a board with no fleetd scans as before. -->

## Motivation

In the 2026-12-09 Bitbucket run the board's scan (`plot-scan-walk.mjs`) made 166 PR-list calls in one hour. In the same hour fleetd made 202 `pr-list` calls, 62 of them `--state open`. Issue #4100 records the numbers.

Verified on `origin/main` at `da754c37d` on 2026-12-10. Four citations in the issue have moved, and the corrected locations are:

- **The board scans when it does not own the scan.** `fleetOwnsScan` lives in `packages/domain/src/rules/scan-owner.ts:38` and holds while fleetd's heartbeat reads `live` with no late `scan` loop. `packages/board/src/server/fleet.ts:3764` calls it. When it does not hold, `:3766` runs `scanOnce` with `record: false`, and the board's state starts with `listingHeld: null` (`:3933`).
- **The listing lives in fleetd's memory.** `scanOnce` adopts a host read into `state.listing` and `state.listingHeld` (`packages/fleet/src/shared/fleet-scan.ts:1094-1107`). Nothing writes it to disk. A shell scan receives it only as `PLOT_PR_LISTING`, which `readCarriedPrStates` reads at `packages/board/src/server/entry/scan-walk.ts:265`; the `fleet-scan.ts:1077` the issue cites is the comment that says the variable is never handed to the shell empty.
- **A scan with no carried listing sweeps.** `scan-walk.ts:272-295` asks `--state open --rich --branch …` and `--state settled --branch …` for every tracked branch. On Bitbucket each call is `bb_branch_sweep` (`skills/plot/scripts/plot-host.sh:1288`), one request per tracked branch and state. The issue cites `scan-walk.ts:265-292` in the domain; the file is in the board package.
- **fleetd asks the open listing unwindowed on every delta.** `readGithubListing` does at `fleet-scan.ts:594` and `readBitbucketListing` at `:665` and `:671`. The PR pass's pending and review re-ask asks `host.prListing({ state: 'open', rich: true })` again at `packages/fleet/src/shared/pr-refresh.ts:1651`. Two loops in one process buy one question twice.
- **The comment is stale.** `fleet.ts:467-471` says the Bitbucket arm never sets `listingHeld`; `fleet-scan.ts:1106-1107` sets it.

CLAUDE.md's *A second consumer reads its own last whole answer plus a host delta* says the carried listing is fleetd's own and is not the PR index. This plan keeps that and gives the carried listing a file, with fleetd as its one writer.

## Design

### Approach

- **`[decision-store-file]` fleetd persists its carried listing as `.plot/state/index/scan-listing.json` under the common git dir.** The file is `{v, backend, at, fullReadAt, complete, rows}`, with the rows `scanListingRowsOf` already produces. A domain entity encodes and decodes it with a version constant, a port in `packages/domain/src/ports/` names the read and the write, and an adapter beside `adapters/issue-index/` writes it by temp file and `rename`. The index home override follows `PLOT_ISSUE_INDEX_HOME`'s pattern so a suite never touches the operator's file.
- **`[decision-one-writer]` fleetd's `scanOnce` is the one writer.** It writes after it adopts a host read, only where its caller passes `record: true`, and never from the board's display scan (`record: false`). A test in the style of `one-issue-index-writer.test.ts` fails when a second source file builds the real store with a write.
- **`[decision-file-never-says-no]` The file supplies a listing and never the absence of one.** A reader takes the file only where it decodes at the current version, names the reader's backend, reads `complete: true` and its `at` lies within the bound. Every other case asks the host as today. A row missing from a complete listing keeps the meaning it has for the carried listing today; the file adds no new claim.
- **`[decision-readers]` The board's `scanOnce` and the shell scan read the file before the host.** In `scanOnce`, a cold state (`listing === ''`) seeds `listing`, `listingHeld` and `listingAt` from a fresh file and spends no listing call. `plot-scan-walk.mjs` reads the file through a bundle when `PLOT_PR_LISTING` is empty, and its `--branch` sweep stays the fallback. fleetd's own start reads it too, so a restart does not start cold.
- **`[decision-bound]` The bound is two listing intervals, `2 * LISTING_REFRESH_MS` (120 s).** A listing older than that is a listing fleetd has stopped refreshing, and the board asks the host as it does with no fleet. The `at` of the file is the time of the host read, not of the write.
- **`[decision-one-open-listing]` One open listing per fleetd pass serves `scanOnce` and the re-ask.** The scan keeps the open rows it asked, with the read's time, in the fleetd process. The PR pass's pending, review and mergeability re-ask takes them when they are no older than the pass's own beat and asks the host only for the numbers they do not answer. The memo is in memory and not in the file, because the re-ask needs the `--rich` fields the carried listing does not hold.
- **`[decision-comment]` The `listingHeld` comment states the current behaviour.** It says both backends set it and names `scanListingWindowFor` as its reader. This ships with the first slice, which adds the second reader.
- **`[decision-claude-md]` The slice that changes behaviour amends CLAUDE.md.** The paragraph *A second consumer reads its own last whole answer plus a host delta* gains the file, its one writer, its bound and its three readers, and says the `.list-arrived` and `.list-complete` markers are now also persisted by fleetd. The corpus tier needs no new entry: no duplicated rule is added.

### Open Questions

- [ ] `[question-which-calls]` The 166 board calls may come from `scanOnce`'s in-process `readBitbucketListing` and not from the shell sweep. The first slice counts both paths with fleetd stopped and a Bitbucket sandbox, and records which path the hour's calls took before it changes either reader. Recommendation: read the file on both paths; the counting test proves each.
- [ ] `[question-tracked-set]` The Bitbucket listing keeps rows for the branches tracked at the read (`onTracked`). A board tracking a branch fleetd did not track would read a listing that lacks it. Recommendation: the file records the tracked branch count and a reader whose own tracked set is not a subset asks the host.
- [ ] `[question-bound]` Two listing intervals is a guess from `LISTING_REFRESH_MS`. A backed-off fleetd (`listingBackoff`) writes less often than that. Recommendation: the slice measures the write interval over one day of a Bitbucket run and sets the bound to its 95th percentile plus one interval.
- [ ] `[question-fleetd-down]` With fleetd stopped the file ages out and the board scans as today. A board-side writer would make the board a second writer. Recommendation: none; `plot-pr-reader.mjs` is the precedent for a reader-lock writer and a later plan can extend it if the measurement asks for it.

## Slices

### The store file and its readers

- `bug/the-board-reads-fleetds-listing` — fleetd writes the carried listing to its store file, and the board's scan, the shell scan and fleetd's start read it before the host <!-- builds: the scan-listing entity, port and file adapter in packages/domain, the write in scanOnce, the seed in scanOnce and plot-scan-walk.ts, the one-writer test, the CLAUDE.md paragraph, the listingHeld comment in fleet.ts --> <!-- tests: tests that fail before the change. packages/domain/test: the entity round-trips a listing and refuses a wrong version, a missing field and a non-array rows (fails before: no entity). adapter test: a write leaves no temp file and a torn file decodes as unreadable. packages/fleet/test/unit: scanOnce with record true over a fake host writes the file after a host read and writes nothing after a refused read; scanOnce with record false writes nothing. packages/fleet/test/unit/one-scan-listing-writer.test.ts: no source file outside the scanOnce writer builds the real store with a write. packages/board/test: a board scanOnce over a fake Bitbucket host with a fresh file present makes zero pr-list calls (fails before: one open and one all call, plus one sweep per tracked branch); with the file absent the call count equals today's; with a file older than the bound, a file for another backend, an other-version file and a complete: false file the call count equals the absent case. test/reconcile: plot-scan-walk.mjs with PLOT_PR_LISTING empty and a fresh file makes no pr-list call and with no file makes the sweep calls it makes today. packages/fleet/test/unit: the Bitbucket arm sets state.listingHeld after a read (guards the comment) --> → TBD → #4115

### One open listing per fleetd pass

- `bug/one-open-listing-per-fleetd-pass` — the scan's open rows serve the PR pass's re-ask inside one fleetd pass <!-- builds: the open-listing memo in packages/fleet/src/shared/fleet-scan.ts and pr-refresh.ts, the re-ask reading it --> <!-- tests: tests that fail before the change. packages/fleet/test/unit: one fleetd pass with a pending OPEN row in the store and a delta due makes one pr-list --state open --rich call over a fake host (fails before: two); a memo older than the beat makes the re-ask ask the host; a number the memo does not hold is asked by number; a refused or partial open listing leaves the re-ask asking the host; the re-ask's mergeability-owed numbers still ride the one call --> → TBD → #4119

## Notes

Created on 2026-12-10 from issue #4100. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The second slice does not depend on the file. It reads the first slice's `scanOnce` memo and can land before or after it; the order above is the order of the measured saving, because the board's 166 calls exceed the 62 `--state open` calls fleetd makes.

**Docs to update:** the `listingHeld` comment in `fleet.ts`, the module comment of `scan-listing.ts`, the CLAUDE.md paragraph named in `[decision-claude-md]`, and `skills/plot/scripts/README.md` if a new bundle ships.

**Proposed MoSCoW tier:** Should.
