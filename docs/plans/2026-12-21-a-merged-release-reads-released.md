# A merged release reads Released on its card

> Once the release tag exists, the release cell says `Released v<version>` whether or not a release row still binds, and the approve button gives no reason that reads as a fault.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4392
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one domain rule and its card; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged

## Changelog

- The board's release cell says `Released v<version>` as soon as the release tag exists, instead of "no open release PR into the default branch".

<!-- Board impact: the release cell's text and button reason change for a bound card whose version has a tag; the payload gains no field. -->

## Motivation

Release PR #4316 merged on 2026-12-21 at 17:19 UTC as `82202961c`, and `v3.2.0` points at that commit. After the merge, the boards on ani and jyn showed the approve button disabled with "no open release PR into the default branch". The cell did not say that 3.2.0 had merged, so the person read the release as blocked and looked for the cause on two machines.

`releaseStatusLine` (`packages/domain/src/rules/release-group.ts:222`) shows `Released <tag> on <date>` only where the slot's candidate carries `released`, and a candidate carries it only where no row binds (`release-group.ts:78`). A slot whose row still binds goes to `releaseApproveButton` (`packages/domain/src/rules/release-approve-button.ts`), which answers `APPROVE_NO_DEFAULT_ROW` where the hold view has no release row. That is also the state right after the release PR merges. Plan `2026-12-04-a-released-version-reads-released-on-its-card` built the `released` reading; this plan covers the slot it does not reach.

## Design

### Approach

1. Change the two tests that encode the old order to the 2026-12-21 reading, so they fail first: `release-card.test.ts:384` ("lets a bound release PR win over a tag", fixture `tagged([tag120], 'none', [releaseRow({ version: '1.2.0' })])`) and the group-level case at `release-group.test.ts:261`. Each now expects `released` set and the button disabled with no caption.
2. In `releaseCards` (`packages/domain/src/rules/release-card.ts:194`), read the tag whether or not a row binds: `const released = releasedCard(version, tagged);`. A tag wins over a bound row. `stateText` (line 207) already reads `released` first, `unboundReason` stays `''`, and `releaseStatusLine` (`release-group.ts`) already prints `Released <tag> on <date>` and disables the button with no caption for a slot that carries `released`.
3. Keep the bound row's `rowId` on a tagged card, and add a test that `releaseTodoEntries` owes no approval for it.
4. Keep `APPROVE_NO_DEFAULT_ROW` for a version with no tag. Between the merge and the tag, which the release workflow pushes, the cell still gives the hold view's reason; this plan accepts that window.

### Kept behaviour

- A released slot with no bound row reads `Released <tag> on <date>` and offers Book as Released where `book` is set — `packages/domain/src/rules/release-group.ts`, `releaseStatusLine`.
- The button's reasons for an open release PR, in their order: origin, PR reading, hold view, passkey — `packages/domain/src/rules/release-approve-button.ts`, `releaseApproveButton`.
- `APPROVE_HOLD_UNREAD` where the payload carries no hold view — same file.
- `RELEASE_READING_MISSING` where the group's reading is missing — `release-group.ts`.
- A bound card whose version has no tag keeps `releaseApprovable`'s answer for its row — `release-card.ts`, `releaseCards`. Only the order of tag and row changes: a tag now wins over a bound row.

### Open Questions

- [x] `[question-merged-reading]` Which reading tells the cell that the bound PR merged: the row's PR reading, or the tag list the card already reads? Read the 2026-12-21 payload shape in the test before choosing; prefer the reading that exists. → 2026-12-22: the tag list. `releaseCards` already receives `tagged` for every card and discards it where a row binds (`release-card.ts:194`). `releasedCard` (`release-card.ts:109`) reads only the version and the tags. The row's PR reading cannot answer: `ReleaseRowReading` (`release-card.ts:16`) has no state, and `ReleasePrReading.open` (`release-approvable.ts:15`) was the stale reading on 2026-12-21.
- [x] `[question-why-bound]` Why did the merged PR's row still bind? Where the row list should drop a merged release PR, that is the defect to fix instead. → 2026-12-22: the row binds by design. The server builds the release row from every PR of the release branch whatever its state, and `releaseKnown` (`packages/domain/src/rules/release-row-pr.ts:22`) keeps a merged PR while its head is the branch tip. The row source moved out of this repository with the board group (`0299284ef`), into the extension that renders the Delivery tab. On 2026-12-21 the row's PR reading (an open-only cache) still read OPEN while the hold view, read from the PR index, found no open release PR, so `releaseApproveButton` reached `APPROVE_NO_DEFAULT_ROW` (`release-approve-button.ts:49`). With a fresh reading the row binds with `open: false`. So this plan fixes the card: a tag wins over a bound row.

## Slices

### Released after merge

- `bug/a-merged-release-reads-released` — read a card as released once its version's tag exists, whether or not a row binds, with the 2026-12-21 reading as the test <!-- builds: no new export; the tag reading in releaseCards -->

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`).
