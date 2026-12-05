# A recorded slice PR reaches the index in one pass

> The PR reader asks the host once for a pull request that a slice line records and the PR index does not hold, and folds the answer into the index in the same pass, so the board, the review pass and the merge pass know a fleet-opened PR without a shorter listing interval.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3879
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3880 merged
- **Started:** 2026-12-04, Jan Wloka, `feature/the-pr-pass-asks-a-recorded-pr`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-slice-row-reads-its-recorded-pr`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- The PR reader asks the host for a pull request that a slice line records as `→ #N` and the PR index does not hold, and folds the answer into the index in the same pass. A slice PR that the fleet opens reaches the board, the review pass and the merge pass within one PR pass, also where the listing interval is stretched.
- The board shows a slice's recorded `→ #N` as the slice's PR where the PR index holds no row for it yet, and no longer reads `no PR yet` for a slice whose plan records a PR.

<!-- Board impact: yes. The Delivery row's progress pill and the plan card read the slice line's own PR record; the plan format does not change. -->

## Motivation

Issue #3879. In the Bitbucket run of 2026-12-03 (Plot 2.40.0, parent plan `plot-runs-in-a-bitbucket-code-repository`, Notes, "Bitbucket run 2026-12-03") the agent opened PR #77 at 15:27:10 CET. The board's screenshot at 15:28:10 (`screenshot-1796308090418-1.jpg`, epoch ms 1796308090418) shows the slice row `no PR yet`. The index file `.git/.plot/state/index/bitbucket.json` read at about 15:40 was last written at 15:35 and held PR #77 (run record line 115).

Findings, verified on `origin/main` at `7815a877f` and against the run's logs:

- **The record was most likely written.** `plot-open-pr.sh` reads `plot-host.sh default-branch` (`skills/plot/scripts/plot-open-pr.sh:100`) and `pr-list --state all --limit 200` (`:117`), stops at `--dry-run` (`:219`), else calls `pr-create` (`:226`) and then runs `plot-record-pr.mjs` (`:239`), which pushes `→ #N` with git and spends no host request. `budget.tsv` holds the worker's Bitbucket requests at 15:27:01 `default-branch`, 15:27:02 and 15:27:03 `pr-list`, 15:27:07 `default-branch`, 15:27:08 and 15:27:09 `pr-list`, 15:27:11 `pr-create`: two runs of the opener's reads, the second ending in `pr-create`. The run report says `develop` at `b436340` holds `→ #77` (report line 44). The logs do not show when the record commit reached `develop`.
- **No board reading takes the PR from the record, on any host.** The Delivery row's pill reads `no PR yet` where `facts.pr` is undefined (`packages/domain/src/rules/delivery-work-columns.ts:72`). `facts.pr` comes from the payload row's `pr` (`packages/board/src/app/lib/agent-rows/delivery-row-facts.ts:28-29`, `:62`), and the payload rows take their PR from the maps fleetd's snapshot carries (`packages/board/src/server/fleet.ts:3383-3384`), which the PR pass builds from host answers. The plan card matches a recorded number to its slice only through the PR index's head (`recorded: meta.prs.filter((number) => prHeads.get(number) === branch)`, `packages/board/src/server/board.ts:3308-3311`, `prHeads` at `:3033`), so a record with no index row answers nothing (`packages/domain/src/rules/unrecorded-slice-prs.ts:41-57`). The defect is not specific to Bitbucket; Bitbucket makes it visible because its listing interval stretches.
- **The review and merge passes read the index only.** `slicePrNext` (`packages/domain/src/rules/slice-pr-next.ts:612`) selects from the PR index's OPEN rows, and the merge arm selects through the same rows. A PR the index does not hold reaches neither pass.
- **The listing interval stretched to about 5 minutes.** On the shell reader, fleetd's Bitbucket listing with the Jenkins overlay ran at 15:22:23, 15:27:23, 15:28:23 and 15:35:23 (`budget.tsv`). On the in-process reader from 15:57, the open listing (`pr-list-state=OPEN`) ran at 15:57:17, 15:58:17, 16:01:17, 16:06:17, 16:11:13 and 16:12:18. Both `listingSpend` (`packages/domain/src/rules/listing-spend.ts:79`) and the PR pass's `prRefreshMsFor` (`packages/fleet/src/shared/pr-refresh.ts`) stretch the 60 s base by the listing's cost and the account's spend.
- **The evidence does not decide when the index first held #77.** The listing at 15:27:23 ran 13 s after the PR opened and before the screenshot. Neither the budget record nor `fleetd.log` (no timestamps) says whether that listing returned #77 or whether its result reached the board before 15:28:10. The 15:35 time is the file's last write, not its first row for #77.
- **Bought answers about #77 reached no index.** The worker asked `pr-state` at 15:27:38, and fleetd asked `pr-state` at 15:27:42 (`budget.tsv`; the record names the operation, not its subject). Neither answer is folded into the PR index.

## Design

### Approach

- **The PR pass asks the recorded numbers it does not hold.** The reader-lock holder's PR pass, fleetd or `plot-pr-reader.mjs`, takes the `→ #N` numbers that a live plan's slice lines record for this repository, and asks `Host.prState(N)` for each number the PR index holds no row for. It folds an answered row into the index and its maps through `writePrStore` as a partial answer, under the same fence as the listing fold. The shape is `refreshForeignPrStore`'s (`packages/fleet/src/shared/foreign-pr-refresh.ts:51-80`, called at `pr-refresh.ts:1778`): a named-PR callback, a host question per missing PR, and one writer.
- **It runs on the PR beat, not behind the listing's gate.** The 60 s PR beat (`PR_READ_BEAT_MS`, `packages/domain/src/rules/pr-status.ts:117`) runs the targeted asks also where the stretched listing is not due, so a recorded PR waits at most one beat after fleetd reads the record. A held rate-limit back-off skips the asks. A number is asked at most once per beat, a pass asks at most a fixed number of numbers, and a number the host does not answer, or answers as not found, is asked again no sooner than 10 minutes later.
- **The index invariants hold.** One writer: only `pr-refresh.ts` calls `foldPrIndex`, and the opener and the board write nothing. The index never says no: a missing or not-found answer writes no row and removes none. An OPEN row from `prState` is a bought, non-terminal answer like the listing's OPEN rows, and the review and merge controllers re-ask the head before they act, as they do today.
- **The board reads the record before the index.** A domain reading keeps the slice line each own-repository `→ #N` sits on. `unrecordedSlicePrs` answers a slice's recorded number from that line, with the index row's URL where one exists and the host's PR URL scheme otherwise. The Delivery row's progress pill reads `PR #N recorded` for a slice whose line records a PR and whose index row is missing, and `PR open` once the row reads OPEN. This reading spends no host request, because the record is git state.
- **No opener-side write.** The agent that opens the PR knows the number, but it runs on a desk and does not hold the reader lock, so it cannot write the index. The record on the plan branch, written since #3847, is the channel from the opener to the reader.

### Open Questions

- [ ] `[question-record-source]` Where does the PR pass read the recorded numbers? Recommended: fleetd from its plan walk's slice lines, `plot-pr-reader.mjs` from the board's plan reading, both through one domain rule over the plan text; the pass takes them as a callback, as the foreign PR world does.
- [ ] `[question-record-latency]` How soon does fleetd see a record pushed to the default branch? The record lands on `origin/<default>` or a sprint branch; fleetd reads it after its next fetch. Recommended: measure the fetch cadence in the first slice's tests and name it in the plan; do not add a fetch.
- [ ] `[question-asks-per-pass]` How many numbers does one pass ask? Recommended: at most 5, newest first; a plan rarely records more than one new PR per pass.
- [ ] `[question-no-pr-yet-wording]` Does `no PR yet` still say no where neither a record nor an index row exists? It reads the absence of an index row as no PR, which the index cannot claim. Recommended: keep the words where the plan records no PR and the PR index reads complete, else `PR unread`; decide in the board slice.
- [ ] `[question-checks-on-ask]` Does the targeted ask request checks (`prState(N, { withChecks: true })`)? On Bitbucket with Jenkins the checks spend Jenkins requests; with build statuses they spend one more Bitbucket request. Recommended: yes, so the review pass can select the row in the same pass.

## Slices

### Fold

- `feature/the-pr-pass-asks-a-recorded-pr` — the reader-lock holder's PR pass asks `prState` for each `→ #N` a live plan's slice line records and the PR index holds no row for, and folds an answered row into the index and its maps through `writePrStore` on the 60 s PR beat, outside the stretched listing gate <!-- builds: refreshRecordedPrs, the PR pass's targeted ask for recorded PRs --> <!-- tests: a recorded number with no row is asked once and its OPEN row is in the index and the maps after the pass; a number the index holds is not asked; a not-found or failed answer writes no row and is not asked again within 10 minutes; a held back-off asks nothing; a pass asks at most the cap; a process that does not hold the reader lock asks nothing; one-pr-index-writer holds --> → #3886

### Board

- `bug/a-slice-row-reads-its-recorded-pr` — the plan card and the Delivery row read a slice line's own `→ #N` where the PR index holds no row for it: `unrecordedSlicePrs` answers the recorded number from the slice line, and the progress pill reads `PR #N recorded` instead of `no PR yet` <!-- builds: sliceRecordedPrs, a domain reading of the PR each slice line records --> <!-- tests: domain tests: a slice line with → #N and no index row answers that number with recorded true; with an OPEN row it answers the row's URL; a slice with no record and no row answers nothing; the progress pill reads PR #N recorded from the domain property; a board unit test renders it --> → #3893

## Notes

Created on 2026-12-04 from issue #3879, the finding the deferred slice `bug/fixes-from-the-bitbucket-run` named as an issue of its own.

### Request cost

Measured from the run's `budget.tsv` (Bitbucket rows, 2026-12-03): one `pr-state` call costs one Bitbucket request (15:27:38 worker, 15:27:42 fleetd). The open listing costs one request plus one `pr-list-statuses` request on the in-process reader (15:57:17 to 15:58:18). The highest rolling hour held 182 requests against the 800 limit of one user API token.

- **Targeted ask:** 1 Bitbucket request per slice PR, 2 where the checks come from the build statuses, plus at most 6 an hour per number while the host does not answer. The run opened one slice PR, so the ask adds 1 to 2 requests to the highest hour: 182 to at most 184.
- **Unstretched listing, for comparison:** an open listing every 60 s at 2 requests costs 120 an hour, against about 24 an hour at the measured 5-minute interval. It adds about 96 requests every hour, whether or not a PR opened: 182 to about 278.
- **Board slice:** no host request; the record is git state.

### Proposed tier for the next sprint

- `feature/the-pr-pass-asks-a-recorded-pr` — Must. Without it a fleet-opened PR waits up to one stretched listing interval before the review and merge passes can select it.
- `bug/a-slice-row-reads-its-recorded-pr` — Should. It removes the false `no PR yet` at no request cost; the fold slice alone shortens the wrong reading to one PR beat.
