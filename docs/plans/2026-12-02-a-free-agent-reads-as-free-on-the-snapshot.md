# A free agent reads as free on the snapshot

> The board shows a free fleet agent with its real state while it serves fleetd's snapshot, and the Bitbucket API bucket shows an estimated remaining count instead of `api not recorded`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3818
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/board-free-desks-unknown`
- **Started:** 2026-12-01, Jan Wloka, `bug/the-bitbucket-api-budget-reads-an-estimate`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- The board no longer shows free fleet agents as `unknown` ("! N not read") while it serves fleetd's snapshot.
- On Bitbucket, the board's machine row shows the API bucket's remaining requests as an estimate from the requests counted in the trailing hour, instead of `api not recorded`.

<!-- Board impact: yes. The agent strip and the machine row change; the plan format does not. -->

## Motivation

- Issue #3818 part 1: with fleetd running and `/api/fleet` at `viewSource: "snapshot"`, every free agent that `plot-dispatch.sh --start N` started reads `state: "unknown"`. `snapshotRegistryOptions` in `packages/board/src/server/fleet.ts` (about lines 3420-3456) answers liveness only from `snapshot.readings.workers`, and fleetd fills that reading only for desks whose branch a plan names (`readDeskReadings`, `packages/domain/src/workflows/plan-walk-desks.ts`). A free desk is detached with `"branch": ""`.
- PR #3819 (branch `fix/board-free-desks-unknown`, opened 2026-12-01 outside the fleet, one commit) reads the desks with no snapshot reading live through `deskLiveness` and keeps the snapshot's answer for every other desk. It adds a changeset (`@plot-pm/board`: patch, `plot`: patch) and one unit test.
- Issue #3818 part 2: on Bitbucket, `/api/fleet` reads `machine.host.buckets = [{bucket: 'api', limit: 800, remaining: null}]`. The machine row reads the budget record (`packages/board/src/server/machine-reading.ts`). A GitHub call records `remaining` from the response's `X-RateLimit-*` headers with basis `actual` (`plot_harvest_headers`, `skills/plot/scripts/plot-host.sh`). Bitbucket Cloud sends no such headers, so a shell call records basis `predicted` with `remaining` absent (`budget_reading`, `plot-host.sh:3466-3475`). `bbLimitReading` (`packages/domain/src/rules/bb-ledger.ts`) derives `remaining` from `bb`'s own ledger, but only where that ledger reports a request count and a ceiling.

## Design

### Approach

- **Slice 1 is PR #3819.** It is not mergeable as it stands, for two reasons. Its head `fix/board-free-desks-unknown` is outside `Branch prefixes`, and `plot-plan-meta.sh` reads no branch from a slice line that names it: the slice parses empty, so the fleet would open the next slice at once and delivery would not see the PR. So the slice line names `bug/board-free-desks-unknown` and keeps the PR's number; see `[question-head-branch]`. And the PR decides liveness in the board and starts a process on the snapshot path; the layering rule puts the decision in the domain and the spawn in an adapter. Recommended: keep the PR and its test, and move the free-desk read behind the registry's existing adapter seam, so `snapshotRegistryOptions` passes a liveness port and decides nothing.
- **Slice 2 estimates on read.** Where the newest budget line for a connector and bucket has basis `predicted`, a known `limit` and no `remaining`, the budget reading answers `remaining = max(0, limit - spent in the trailing hour)` with basis `predicted`. The record keeps what it recorded; the estimate is derived on each read, so no file holds a verdict. The board shows the number with the word *estimated*.

### Open Questions

- [ ] `[question-head-branch]` How does PR #3819 reach the slice's branch? Recommended: push its one commit to `bug/board-free-desks-unknown`, open the PR from that branch through `plot-open-pr.sh`, close #3819 with a link, and replace the slice line's PR number with the new one. Adding `fix/` to `Branch prefixes` for one PR is the other route and changes the repository's config.
- [ ] `[question-spawn-on-snapshot]` May the snapshot path start a process for a free desk? Recommended: yes, bounded to the free desks only, as the PR does, with a test that a snapshot holding no free desk still starts no process (the existing "spawns 0 processes in 12 beats" specs).
- [ ] `[question-free-desk-in-fleetd]` Should fleetd read free desks into the snapshot instead? Recommended: not in this plan; the desk stage answers who works each branch, and a free desk has none.
- [ ] `[question-estimate-window]` Which spend counts? Recommended: every line the budget record holds for that connector, account and bucket in the trailing 3600 s, the window `bb` uses (`BB_BUDGET_WINDOW_S`).

## Slices

### Free desks

- `bug/board-free-desks-unknown` — the board reads a free desk the snapshot holds no worker reading for live, and keeps the snapshot's answer for every other desk <!-- builds: the free-desk liveness read on the snapshot path --> <!-- tests: a snapshot with a branch desk and a free detached desk keeps running for the first and reads the second as not unknown; a snapshot with no free desk starts no process --> → #3822

### Budget

- `bug/the-bitbucket-api-budget-reads-an-estimate` — the budget reading answers an estimated `remaining` for a `predicted` line with a known limit and no remaining, and the machine row shows it as an estimate <!-- waits: bug/board-free-desks-unknown --> <!-- builds: the trailing-hour remaining estimate of the budget reading --> <!-- tests: a predicted line with limit 800 and 300 requests in the trailing hour reads remaining 500 as predicted; a line older than an hour counts nothing; an actual GitHub line is unchanged; the machine row renders the word estimated from a domain property --> → #3829

## Notes

Created on 2026-12-02 for the sprint plot-builds-axsy.
