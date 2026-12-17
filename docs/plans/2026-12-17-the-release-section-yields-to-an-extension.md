# The Release section yields to an extension that owns release

> The Planning tab hides its Release section where an installed board extension declares that it replaces the release view, and the section stops offering a hand merge for a release PR and says "nothing is owed" once.

## Status

- **State:** Draft
- **Type:** feature
- **Review:** pr
- **Impl:** own branches
- **Shape:** A — the board extension contract and the Planning tab's view rule; a technology expert

## Changelog

- A board extension can declare `replaces: ["release"]`. Where an installed extension declares it, the Planning tab shows no Release section; the extension shows release instead.
- The Release section no longer shows a `plot-ask.mjs merge` command for the release PR, which that command refuses as `release-pr`.
- The Release section says "nothing is owed" once, under Book as Released, where it said it twice.

<!-- Board impact: the extension contract (`packages/board/src/contract/extension.ts`) gains an optional field, and `GET /api/extensions` lists it. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

Since the split of 2026-12-17, the Delivery tab lives in the private plot-factory repository as a board extension. That tab shows the release PR, its approval and its booking. A board with the extension installed shows the same release twice: once on the Delivery tab and once in the Planning tab's Release section. A board without the extension has only the Release section, so the section stays the release view for public Plot.

The section also has two defects, seen on #4262 (release 3.1.0):

- It shows "Merge by hand: `plot-ask.mjs merge 4262 <sha>`" and, under it, "plot-ask.mjs merge refuses a release PR as release-pr". The command it offers always refuses: `mergeAt` refuses a `changeset-release/` PR as `release-pr` (`packages/domain/src/workflows/merge.ts:386`), and `handMerge` does the same (`workflows/hand-merge.ts:120`). Every PR this section shows is a release PR.
- Where no release owes a booking, the unbooked line prints `view.finish.reason` ("nothing is owed") and the Book as Released button's caption prints the same reason, so the text shows twice.

## Design

### Approach

**The declaration.** An extension module exports an optional `replaces`, a list of built-in view names. The one name this plan defines is `release`. `BoardExtensionModuleSchema` accepts it, refuses an unknown name, and `GET /api/extensions` lists it on `BoardExtensionListing` as `replaces: string[]` (empty where the module declares none). `board-extension.json` stays `{ module }`: the file names the module, and the module describes the extension, as it does for `id`, `label` and `client`.

**The rule.** A domain rule decides whether the section shows, so a unit test asserts it without a browser (CLAUDE.md, *Every rendered state is a domain property*):

- `releaseSectionShown(listing)` in `packages/domain/src/rules/release-section-shown.ts` takes the extension listing as plain values, or `null` while `/api/extensions` has not answered.
- `null` answers `true`: an unanswered listing never hides the section, because a failed read must not remove the release view.
- A listing with an entry whose `replaces` holds `release` answers `false`; every other listing answers `true`.

`App.tsx` renders `<ReleaseSection>` only where the rule answers `true`, from the same listing `shownExtensions` already reads.

**The hand merge.** `releaseViewOf` drops the `merge` action and `ReleaseSection` drops the "Merge by hand" block. The release PR merges through Approve release (`release-approve`), which the section already shows with its disabled reason.

**One "nothing is owed".** Where `unbooked` is `none`, the unbooked line shows "no release owes a booking" in place of `view.finish.reason`, and the button caption keeps "nothing is owed". The `unread` and `unaskable` reasons stay on both, because each names a failed read the person needs to see beside the action it disables.

### Kept behaviour

- The Release section's reads and its poll — `ReleaseSection` in `packages/board/src/app/components/ReleaseSection.tsx`, `GET /api/release-view`, `RELEASE_SECTION_POLL_MS`.
- Approve release with the passkey and its disabled reasons — `approveOf` in `packages/domain/src/rules/release-view.ts`, `releaseApprovable`, `passkeyOriginReason`.
- Book as Released and its reasons, the held sprint's unfinished Must items included — `finishOf` and `finishReason` in `rules/release-view.ts`, `POST /api/release-finish`.
- An extension's tab listing and the Delivery takeover of #4282 — `shownExtensions` and `deliveryTab` in `packages/board/src/app/lib/tab-renderers.ts`, `ExtensionTab` in `App.tsx`.
- An extension module with no `replaces` loads and lists as before — `BoardExtensionModuleSchema`, `packages/board/src/server/extensions.ts`.
- `plot-ask.mjs merge` keeps refusing a release PR as `release-pr` — `mergeAt` in `workflows/merge.ts`, `handMerge` in `workflows/hand-merge.ts`.

### Open Questions

- [ ] `[question-replaces-in-module-or-file]` The declaration sits on the extension module, beside `id` and `label`. The alternative is `board-extension.json`, which the board reads before it loads the module; the board needs the answer only after the listing, so the module suffices. A reviewer confirms or moves it.
- [ ] `[question-plot-factory-adopts]` plot-factory's Delivery extension adds `replaces: ["release"]` in its own repository. That change is plot-factory's slice, outside this plan.

## Slices

### The extension declares what it replaces

- `feature/an-extension-declares-what-it-replaces` — `replaces` on the extension module and the listing, `releaseSectionShown`, and the Planning tab hides the section on it <!-- builds: releaseSectionShown, the rule that hides the Release section -->

### No hand merge for a release PR

- `bug/the-release-section-offers-no-hand-merge` — drop `merge` from `releaseViewOf` and the "Merge by hand" block from `ReleaseSection` <!-- builds: ReleaseView without a merge action -->

### Nothing is owed shows once

- `bug/nothing-is-owed-shows-once` — the unbooked line names the absence in its own words where `unbooked` is `none` <!-- builds: the unbooked line's none wording -->

## Notes

- Seen 2026-12-17 on the Planning tab, release PR #4262 (3.1.0).
