# A merged release reads Released on its card

> Once the release PR merges, the release cell says `Released v<version>` and the approve button gives no reason that reads as a fault.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #4392
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one domain rule and its card; nobody special

## Changelog

- The board's release cell says `Released v<version>` as soon as the release PR has merged, instead of "no open release PR into the default branch".

<!-- Board impact: the release cell's text and button reason change; the payload gains no field unless question-merged-reading needs one. -->

## Motivation

Release PR #4316 merged on 2026-12-21 at 17:19 UTC as `82202961c`, and `v3.2.0` points at that commit. After the merge, the boards on ani and jyn showed the approve button disabled with "no open release PR into the default branch". The cell did not say that 3.2.0 had merged, so the person read the release as blocked and looked for the cause on two machines.

`releaseStatusLine` (`packages/domain/src/rules/release-group.ts:222`) shows `Released <tag> on <date>` only where the slot's candidate carries `released`, and a candidate carries it only where no row binds (`release-group.ts:78`). A slot whose row still binds goes to `releaseApproveButton` (`packages/domain/src/rules/release-approve-button.ts`), which answers `APPROVE_NO_DEFAULT_ROW` where the hold view has no release row. That is also the state right after the release PR merges. Plan `2026-12-04-a-released-version-reads-released-on-its-card` built the `released` reading; this plan covers the slot it does not reach.

## Design

### Approach

1. Write a failing test in `release-group.test.ts` from the 2026-12-21 reading: a bound slot whose PR reading is merged, and a hold view with `holdable: 'no-row'`.
2. Read the slot as released where the version's tag exists or the bound PR reads merged, whether or not a row binds. The text is `Released <tag> on <date>`, or `Release <version> merged, booking` before the tag is read. The button is disabled with no caption, as for a released slot today.
3. Keep `APPROVE_NO_DEFAULT_ROW` for a version with no merged release PR and no tag.

### Kept behaviour

- A released slot with no bound row reads `Released <tag> on <date>` and offers Book as Released where `book` is set — `packages/domain/src/rules/release-group.ts`, `releaseStatusLine`.
- The button's reasons for an open release PR, in their order: origin, PR reading, hold view, passkey — `packages/domain/src/rules/release-approve-button.ts`, `releaseApproveButton`.
- `APPROVE_HOLD_UNREAD` where the payload carries no hold view — same file.
- `RELEASE_READING_MISSING` where the group's reading is missing — `release-group.ts`.

### Open Questions

- [ ] `[question-merged-reading]` Which reading tells the cell that the bound PR merged: the row's PR reading, or the tag list the card already reads? Read the 2026-12-21 payload shape in the test before choosing; prefer the reading that exists.
- [ ] `[question-why-bound]` Why did the merged PR's row still bind? Where the row list should drop a merged release PR, that is the defect to fix instead.

## Slices

### Released after merge

- `bug/a-merged-release-reads-released` — read a bound slot as released once its PR merged or its tag exists, with the 2026-12-21 reading as the test <!-- builds: no new export; a branch in releaseStatusLine -->

## Notes

Found in the W51 retro (`docs/sprints/2026-W51-one-person-one-agent-path.md`).
