# A merged release reads Released on its card

> Once the release tag exists, the release cell says `Released v<version>` whether or not a release row still binds and whether or not a sprint still names the version, and the approve button gives no reason that reads as a fault.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** path-to-release
- **Issue:** #4392
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one domain rule and its card; nobody special
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4394 merged
- **Rounds:** 1
- **Started:** 2026-12-22, Jan Wloka, `bug/a-merged-release-reads-released`
- **Delivered:** 2026-12-22
- **Released:** 2026-12-23, v3.3.0

## Changelog

- The board's release cell says `Released v<version>` as soon as the release tag exists, instead of "no open release PR into the default branch", also after the sprint that named the version has closed.

<!-- Board impact: the release cell's text and action change for a bound card whose version has a tag: it reads `Released <tag> on <date>` and offers Book as Released where `book` is set, or no action; it shows no Approve button. The payload gains no field. -->

## Motivation

Release PR #4316 merged on 2026-12-21 at 17:19 UTC as `82202961c`, and `v3.2.0` points at that commit. The W51 sprint closed four minutes later (`df390c38e`). After the merge, the boards on ani and jyn showed the approve button disabled with "no open release PR into the default branch". The cell did not say that 3.2.0 had merged, so the person read the release as blocked and looked for the cause on two machines.

`releaseStatusLine` (`packages/domain/src/rules/release-group.ts:221`) shows `Released <tag> on <date>` only where the slot's candidate carries `released`. Two paths leave it unset:

- **A targeted card whose row binds.** `releaseCards` reads the tag only where no row binds (`release-card.ts:194`). The slot goes to `releaseApproveButton` (`packages/domain/src/rules/release-approve-button.ts`), which answers `APPROVE_NO_DEFAULT_ROW` (line 52) where the hold view has no release row. That is also the state right after the release PR merges.
- **An untargeted card.** Once no Active sprint names the version, the bound row becomes an untargeted card, and that card sets `released: null` (`release-card.ts:236`). The tag reading also covers only the versions an Active sprint names. This is the state the person saw on 2026-12-21, after the sprint closed.

Plan `2026-12-04-a-released-version-reads-released-on-its-card` built the `released` reading; this plan covers the two slots it does not reach.

## Design

### Approach

1. **Change the tests that encode the old order first.** `release-card.test.ts:384` ("lets a bound release PR win over a tag", fixture `tagged([tag120], 'none', [releaseRow({ version: '1.2.0' })])`) and the group-level case at `release-group.test.ts:261` now expect `released` set. The group fixture uses hold view `holdable: 'no-row'` and a `ready` PR reading, and asserts `text === 'Released v1.2.0 on 2026-12-03'`, `caption === null` and `button.reason === ''`.
2. **A tag wins over a bound row on a targeted card.** In `releaseCards` (`release-card.ts:194`): `const released = releasedCard(version, tagged);`. `stateText` (line 207) already reads `released` first.
3. **A tag wins on an untargeted card too.** Replace `released: null` at `release-card.ts:236` with `releasedCard(version, tagged)`. Test: no Active sprint names 1.2.0, a row binds 1.2.0, and tag `v1.2.0` exists; `releaseGroup` and `releaseStatusLine` read `Released v1.2.0 on <date>`.
4. **The tag list covers the bound rows' versions.** `releaseTagsFor` reads tags for the versions its caller passes, and that caller is outside this repository, in the extension that builds the Delivery tab. It must pass the bound rows' versions as well as the Active sprints' versions. Link that change by issue in this plan's slice line before the slice merges. Done when: on a board after a sprint closes, the 3.2.0 card reads `Released v3.2.0`.
5. **A released card owes no approval.** `releaseCardApprovable` answers `{disabled, ''}` for a card whose `released` is set (add `released` to its `Pick`), so `releaseTodoEntries` emits no "Approve release" entry for it. Test it with a bound row and a stale `open: true`, CI-green reading, so the test fails on the current code.
6. **A released candidate does not take the slot.** In `releaseStatusLine`, exclude candidates whose `released` is set from `ready` and `bound`. Test: tagged 1.2.0 with a bound row and a `ready` reading, untagged 1.3.0 with a bound row and a `ready` reading; the slot is 1.3.0, the button is `enabled`, and `others` is empty.
7. **Keep `APPROVE_NO_DEFAULT_ROW` for a version with no tag.** Between the merge and the tag, which the release workflow pushes, the cell still gives the hold view's reason; this plan accepts that window.
8. **Update the doc comments** at `release-card.ts:95`, `:167-168` and `release-group.ts:78` to the new order.

### Kept behaviour

- A released slot with no bound row reads `Released <tag> on <date>` and offers Book as Released where `book` is set — `packages/domain/src/rules/release-group.ts`, `releaseStatusLine`.
- The button's reasons for an open release PR, in their order: origin, PR reading, hold view, passkey — `packages/domain/src/rules/release-approve-button.ts`, `releaseApproveButton`.
- `APPROVE_HOLD_UNREAD` where the payload carries no hold view — same file.
- `RELEASE_READING_MISSING` where the group's reading is missing — `release-group.ts`.
- A bound card whose version has no tag keeps `releaseApprovable`'s answer for its row — `release-card.ts`, `releaseCards`. Only the order of tag and row changes: a tag now wins over a bound row.
- `releaseTodoEntries` and `releaseCardApprovable` keep their answers for every card whose `released` is unset.
- `releaseStatusLine`'s slot choice among candidates with no `released` — `ready` first, then `bound`, then `others`.
- `ReleaseGroup.tsx` is unchanged; it reads `line.released` first.

### Open Questions

- [x] `[question-merged-reading]` Which reading tells the cell that the bound PR merged: the row's PR reading, or the tag list the card already reads? Read the 2026-12-21 payload shape in the test before choosing; prefer the reading that exists. → 2026-12-22: the tag list. `releaseCards` already receives `tagged` for every card and discards it where a row binds (`release-card.ts:194`). `releasedCard` (`release-card.ts:109`) reads only the version and the tags. The row's PR reading cannot answer: `ReleaseRowReading` (`release-card.ts:16`) has no state, and `ReleasePrReading.open` (`release-approvable.ts:15`) was the stale reading on 2026-12-21.
- [x] `[question-why-bound]` Why did the merged PR's row still bind? Where the row list should drop a merged release PR, that is the defect to fix instead. → 2026-12-22: the row binds by design. The server builds the release row from every PR of the release branch whatever its state, and `releaseRowPr` (`packages/domain/src/rules/release-row-pr.ts:22`) keeps a merged PR while its head is the branch tip. The row source moved out of this repository with the board group (`0299284ef`), into the extension that renders the Delivery tab. On 2026-12-21 the row's PR reading (an open-only cache) still read OPEN while the hold view, read from the PR index, found no open release PR, so `releaseApproveButton` reached `APPROVE_NO_DEFAULT_ROW` (`release-approve-button.ts:52`). With a fresh reading the row binds with `open: false`. So this plan fixes the card: a tag wins over a bound row.

## Slices

### Released after merge

- `bug/a-merged-release-reads-released` — read a card as released once its version's tag exists, on the targeted and the untargeted path, owe no approval for it, and keep it out of the slot, with the 2026-12-21 reading as the test <!-- builds: no new export; the tag reading in releaseCards --> → #4399

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`).

Panel round 1, 2026-12-22 (`.plot/panels/2026-12-21-a-merged-release-reads-released/`): unanimous amend. The user lens found the untargeted path (steps 3 and 4); without it the plan does not change what the person saw.
