## Implementation brief — an-open-row-the-open-listing-drops-is-asked-by-number

- **Plan (canonical):** `docs/plans/2026-12-07-an-open-row-the-open-listing-drops-is-asked-by-number.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3996 merged
- **Branch:** `bug/an-open-row-the-open-listing-drops-is-asked-by-number` (base: `main`)
- **Ends as:** one PR to `main` (issue #3910, sprint `plot-proves-axsy-unattended`)
- **Review of the code:** PR review through the `Review: pr` channel. `Auto-review` is on.

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

The PR index's delta search asks GitHub's search index (`updated:>$since`). That index updates late, so a merge it had not yet indexed falls below the watermark and no later delta asks about it. `foldPrIndex` keeps every held row on a `delta`, so the row stays OPEN until the daily full read (`PR_FULL_READ_MS`, 24 h, plus 1 h for each failed full read). The board shows the PR as open, the merge memo and idle pass ask `pr-merged` about its branch, and the merge arm can select the row and pay a refused `mergeAt`. No stale row existed when the plan was measured on 2026-12-07 (store: 1023 rows, 9 OPEN), so the defect is not a measured rate. Do not look for one to reproduce; write the failing tests below.

The fix adds a second source of numbers to `refreshRecordedPrs` (`packages/fleet/src/shared/recorded-pr-refresh.ts`):

1. A pure rule, `packages/domain/src/rules/open-sweep.ts`, with `OPEN_SWEEP_MS` (1 h), `openSweepDue(lastAt, now)` and `vanishedOpenNumbers(held, listing)`. Arrow functions, no port, no clock, TSDoc that states behaviour only.
2. In the pass, where the sweep is due, ask one `host.prListing({ state: 'open', limit: PR_LIMIT })` with no `since` and no `rich`, and name the stored OPEN rows (draft included) it dropped.
3. Ask `prState(number)` without checks for each vanished number. Fold a `MERGED` or `CLOSED` answer through `storeRow` with the held row as predecessor, so `withHeldVerdicts` keeps the head's verdicts. Write the fold through `writePrStore(..., 'delta', ...)` behind `fenceFold`.
4. Vanished numbers and recorded numbers share `RECORDED_PR_ASK_CAP` (5), vanished first. A vanished number takes a hold of `OPEN_SWEEP_MS` in `world.nextAt`.
5. The sweep's time lives in the world's memory (add a field to `RecordedPrWorld` and `recordedPrWorld`), never in the store. Stamp it **before** the listing call, so a failed listing waits an hour.

### The decisions the plan settles — do not re-derive them

**Absence alone writes nothing.** The index never says no. The sweep writes only a terminal answer: an `OPEN`, `null`, failed or thrown `prState` answer leaves the row OPEN until the next sweep or the daily full read. Do not delete or close a row because the listing lacks it. CLAUDE.md › "The index never says no" is the invariant a new consumer breaks first.

**`vanishedOpenNumbers` reads a listing only where it is whole.** It names numbers only where `answer === 'answered'` and `complete.open === 'whole'`, or where `answer === 'answered'` with no rows and no refusal. A `partial`, `failed` or `possibly-truncated` listing names nothing. Reason: a truncated listing drops rows that are still open, and the sweep would ask about every one.

**The empty-listing exception (`[decision-empty-listing]`).** GitHub never reads `whole` for an empty answer (`wordOf`, `packages/domain/src/adapters/host/github-pr-listing.ts:242-245` requires `prs.length > 0`). Without the exception, a repository whose last open PR merged unseen keeps that row OPEN for 24 h — the case this plan exists for. The exception is safe because only a terminal `prState` answer is written, and the cap and hold bound the cost.

**The sweep must not depend on `named()`.** The existing pass returns early when `world.named()` answers `null`. A naive edit that adds the sweep after that line passes every test that stubs `named` and fails the one where `named()` answers `null`. Restructure so that a `null` from `named()` skips the recorded numbers only. The other gates stay as they are and cover the sweep too: backend unread, host back-off (`prNextIsBackoff` with `prNextAt` ahead), the issue gate's `backoffUntil` on this connector and account, and no store.

**Rejected alternatives, each killed by a measurement or a constraint:**

- **(a) An overlap on the delta.** GitHub states no bound on its indexing delay and the issue and panel measured none, so an overlap of any size is a guess. It also re-asks every rich row updated inside the overlap on every delta, once a minute.
- **(b) Re-ask every OPEN row older than the delta window.** One `prState` per open PR per hour: 9 to 10 requests an hour on this repository, one per open PR on a Bitbucket estate. The listing costs one request.
- **(c) Fold fleetd's hourly merged listing into the store.** `carriedHeads` (`registryd-main.ts:1194`) lives in fleetd's memory and fleetd's tick runs outside the reader-lock beat and `fenceFold`. A board's `plot-pr-reader.mjs` writes the index when fleetd is stopped and has no such listing. It would add a second, unfenced path to the fold, and the listing holds no `CLOSED` row and is limited to the 500 newest merged PRs.
- **Do not reuse the pending re-ask's rich listing** (`pr-refresh.ts:1629`). Open question `[question-reuse-reask-listing]` is left to a reviewer. The two run in different functions and reuse would couple them.

**Rules carried over unchanged.**

- `pr-refresh.ts` stays the only caller of `foldPrIndex`. The sweep folds through `writePrStore`. `one-pr-index-writer.test.ts` must pass **unchanged**.
- No new store field, so `PR_INDEX_VERSION` stays 9.
- Read the exit and the `ok` of a host answer, not whether a value is empty (`answer.ok && answer.value !== null && answer.value.number === number`, as the existing loop does).
- Do not add the sweep to `PR_REQUESTS_PER_REFRESH`: it does not run on every refresh.
- Fence `false` writes nothing and changes no served map.
- A function you write is an arrow. In `packages/domain/src/` the CI check greps for declarations.

### Done when

The plan's `## Slices` failing-first test list is the specification. Write the tests first and see each fail for the reason it names:

- `packages/domain/test/open-sweep.test.ts` (new): the rule's cases, including draft OPEN named, MERGED/CLOSED never named, null store names nothing, and `openSweepDue` not due at 59 min and due at 60 min.
- `packages/fleet/test/unit/recorded-pr-refresh.test.ts`: the pass's cases. These catch a naive pass that passes without them:
  - *MERGED/CLOSED answer replaces the row and keeps every other row and `complete`* — catches a fold that rebuilds the store from the answers alone.
  - *OPEN, null, failed or thrown answer writes nothing* — catches a sweep that closes on absence.
  - *a second pass within the hour asks no open listing* — catches a sweep with no cadence.
  - *a failed listing asks no number and waits the hour* — catches a stamp written after the call.
  - *the sweep runs where `named()` answers null* — catches the early return described above.
  - *vanished numbers come before recorded numbers under the cap of 5* — catches the wrong order and an uncapped sweep.
  - *a back-off on this connector and account asks nothing; a fence answering `false` writes nothing.*
- `packages/fleet/test/unit/recorded-pr-wiring.test.ts`: both compositions (`registryd-main.ts` near line 3745 and `pr-reader.ts` near line 256) hand `fleetPrs` a world whose sweep is enabled. Check both files for the current line.

Plus:

- **Docs:** append one sentence to CLAUDE.md › "Only a terminal answer is read from the index" naming the sweep (the plan gives suggested wording), then run `./scripts/check-agents-md.sh --write` so `AGENTS.md` follows.
- **Changeset** for package `plot`: the description first (the Changelog line of the plan), then a `<!-- plan: docs/plans/2026-12-07-an-open-row-the-open-listing-drops-is-asked-by-number.md ... -->` block last. Run `./scripts/check-changeset-packages.sh`.
- **Gates:** commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI; a failure there comes back as a correction. Do not run `test:e2e` locally. Do not commit a rebuilt board bundle (`scripts/check-no-bundle-diff.sh`).
- **Shell:** this slice should touch no `.sh` file. If it does, `scripts/check-shell-lines.sh` refuses growth: remove shell elsewhere or write the rule in the domain.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Check `.plot/state/fixer-attempts/<pr>.json` for `inFlight` before a hand fix of the PR.

### Scope guard

This branch owns:

- `packages/domain/src/rules/open-sweep.ts` and `packages/domain/test/open-sweep.test.ts` (new)
- `packages/fleet/src/shared/recorded-pr-refresh.ts`, and the two wiring sites `packages/fleet/src/server/entry/registryd-main.ts` and `packages/fleet/src/shared/pr-reader.ts` only to enable the sweep
- `packages/fleet/test/unit/recorded-pr-refresh.test.ts` and `recorded-pr-wiring.test.ts`
- `CLAUDE.md`, `AGENTS.md`, one changeset

Do not change `foldPrIndex`, `prWindowFor`, `PR_INDEX_VERSION`, `plot-host.sh` or the board.

In flight at dispatch: `bug/a-claim-only-release-asks-the-pr-index` holds `release-claim-reader.ts` and may edit the same CLAUDE.md section. A conflict there is a one-sentence merge; keep both sentences.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
