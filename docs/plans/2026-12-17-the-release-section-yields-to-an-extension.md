# The Release section yields to an extension that owns release

> The Planning tab shows a one-line pointer in place of its Release section where an installed board extension declares that it replaces the release view, and the section stops offering a hand merge for a release PR and states each absence once.

## Status

- **State:** Released
- **Type:** feature
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 3
- **Shape:** I — a small increment on the board extension contract and the Planning tab's view; nobody special
- **Approved:** 2026-12-17, Jan Wloka, plan-PR #4284 merged
- **Started:** 2026-12-17, Jan Wloka, `bug/the-release-section-drops-the-hand-merge-and-the-repeat`
- **Started:** 2026-12-18, Jan Wloka, `feature/an-extension-declares-what-it-replaces`
- **Delivered:** 2026-12-18
- **Verified:** 2026-12-18, delivery 2026-12-18 at 5d1135c, judged at 5d1135c with tools at 5d1135c, 3 supported, 0 refuted
- **Released:** 2026-12-19, v3.1.0

## Changelog

- A board extension module can export `replaces: ["release"]`. Where an installed extension declares it, the Planning tab shows "Release: on the <label> tab" with a link to that tab in place of the Release section.
- The Release section no longer shows a `plot-ask.mjs merge` command for the release PR, which that command refuses as `release-pr`.
- The Release section says "nothing is owed" once, under Book as Released, and "no release PR is open" once, under Approve release, where it said each twice.

<!-- Board impact: the extension contract (`packages/board/src/contract/extension.ts`) gains an optional module export, and `GET /api/extensions` lists it. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

Since the split of 2026-12-17, the Delivery tab lives in the private plot-factory repository as a board extension. That tab shows the release PR, its approval and its booking. A board with the extension installed shows the same release twice: once on the Delivery tab and once in the Planning tab's Release section. A board without the extension has only the Release section, so the section stays the release view for public Plot.

The section also has two defects, seen on #4262 (release 3.1.0):

- It shows "Merge by hand: `plot-ask.mjs merge 4262 <sha>`" and, under it, "plot-ask.mjs merge refuses a release PR as release-pr". The command it offers always refuses: `mergeAt` refuses a `changeset-release/` PR as `release-pr` (`packages/domain/src/workflows/merge.ts:386`), and `handMerge` does the same (`workflows/hand-merge.ts:120`). Every PR this section shows is a release PR.
- Where no release owes a booking, the unbooked line prints `view.finish.reason` ("nothing is owed") and the Book as Released button's caption prints the same reason, so the text shows twice. Where no release PR is open, the PR line prints `view.approve.reason` ("no release PR is open") and the Approve release caption prints the same reason, the same repeat.

## Design

### Approach

**The declaration.** An extension module exports an optional `replaces`, a list of built-in view names, beside `id`, `label` and `client`. The one name this plan defines is `release`. `board-extension.json` stays `{ module }`: the board needs the answer only after it lists the extensions, and the module already describes the extension. The rejected alternative was a `replaces` key in `board-extension.json`, which would have loosened the strict file schema and split the description across two places.

- `BoardExtensionModuleSchema` reads `replaces` as `unknown` and never refuses the module for it, so a malformed value costs the declaration and never the extension. The loader keeps each entry that is a string in `KNOWN_REPLACEABLE` (`['release']`), drops every other entry, and logs `[board] board extension '<id>' replaces unknown view '<name>'; ignored`. A value that is not an array (`replaces: "release"`) drops whole and logs `[board] board extension '<id>' replaces is not a list; ignored`. Matching is exact, so `"Release"` is an unknown name. The extension still loads in every case. An older board therefore loads an extension written for a newer one, which a refusal would not: one unknown or malformed word would have cost the whole Delivery tab. Today the non-strict schema drops a `replaces` key unread (`packages/board/src/contract/extension.ts:68`), and a typed field would have turned a bad value into a skipped extension at `loadRoot` (`packages/board/src/server/extensions.ts:132`).
- `GET /api/extensions` lists `replaces: string[]` on `BoardExtensionListing`, holding only known names, and `[]` where the module declares none.
- A module that fails to import is skipped by the loader (`packages/board/src/server/extensions.ts:181`) and is not listed, so a broken extension never hides the section.
- The field is documented in the TSDoc of `BoardExtensionModuleSchema` in `contract/extension.ts`, which is where plot-factory, the one extension, reads the contract. No separate contract document is written.

**The rule.** A domain rule decides what the Planning tab shows, so a unit test asserts it without a browser (CLAUDE.md, *Every rendered state is a domain property*):

- `releaseSectionShown(listing)` in `packages/domain/src/rules/release-section-shown.ts` takes the extension listing as plain values, or `null` while `/api/extensions` has not answered.
- It answers `{ show: 'section' }` for `null`: an unanswered listing never hides the section, because a failed read must not remove the release view.
- It answers `{ show: 'section' }` for a listing in which no entry's `replaces` holds `release`.
- It answers `{ show: 'pointer', id, label }` for the first entry in listing order whose `replaces` holds `release`. The listing order is the loader's order. A second such entry is a configuration error: the loader logs `[board] board extension '<id>' also replaces 'release'; '<first id>' owns it`, and the pointer names the first.
- The listing decides alone. Where the owning extension's client fails in the browser (a 500 on `client.js`, or a `mount` that throws), the section stays hidden: the extension's tab shows its own load error, and the rule stays a function of the listing.

`App.tsx` passes the rule its `extensions` state, which holds the listing after `shownExtensions` filtered it (`App.tsx:447`), so the pointer names only a tab the app shows. For `section` it renders `<ReleaseSection>`. For `pointer` it renders one line, `Release: on the <label> tab`, whose link switches to the tab `id` through the same tab setter the tab bar uses. The line holds no release facts, so it cannot disagree with the extension's view.

**The hand merge.** `releaseViewOf` drops the `merge` action from `ReleaseView`, and `ReleaseSection` drops the "Merge by hand" block. The release PR merges only through Approve release (`release-approve`), which the section already shows with its disabled reason.

**One "nothing is owed".** Where `unbooked` is `none`, the section renders no unbooked line: the disabled Book as Released button and its caption already say "nothing is owed". The `unread` and `unaskable` reasons keep the line, because each names a failed read the person needs to see beside the action it disables. The view states the choice as a fact, so a unit test asserts it: `ReleaseView.unbooked` keeps `{ state: 'none' }`, and the component renders the line for every other state.

**One "no release PR is open".** Where `pr` is `none`, the section renders no PR line: the disabled Approve release button and its caption already say "no release PR is open". The `unread` and `unaskable` reasons keep the line, for the reason the unbooked line keeps them. `ReleaseView.pr` keeps `{ state: 'none' }`, and the component renders the line for every other state.

**Tests.**

- Domain unit tests for `releaseSectionShown`: `null`, an empty listing, a listing with no `replaces`, one owner, two owners (the first wins).
- Domain unit tests for `releaseViewOf`: no `merge` key, `unbooked` `none` with the finish reason `nothing is owed`, and `pr` `none` with the approve reason `no release PR is open`.
- Board unit tests for the loader: an unknown name, a non-string entry and a non-array value are each dropped and logged, the extension still loads in each case, and a second owner is logged.
- One stubbed browser test: with a listing that replaces `release`, the Planning tab shows the pointer and no `release-section`. `EXPECTED_FILES` and `EXPECTED_TESTS` in `packages/board/test/integration/stubbed-tests-start-no-board.test.ts` rise by one each, with a history comment line.

**Changesets.** The fixes slice carries an `@plot-pm/board` patch changeset. The declaration slice carries an `@plot-pm/board` minor changeset: it adds an optional field to the extension contract and changes no existing extension.

### Kept behaviour

- The Release section's reads and its poll — `ReleaseSection` in `packages/board/src/app/components/ReleaseSection.tsx`, `GET /api/release-view`, `RELEASE_SECTION_POLL_MS`.
- Approve release with the passkey and its disabled reasons — `approveOf` in `packages/domain/src/rules/release-view.ts`, `releaseApprovable`, `passkeyOriginReason`.
- Book as Released and its reasons, the held sprint's unfinished Must items included — `finishOf` and `finishReason` in `rules/release-view.ts`, `POST /api/release-finish`.
- The unbooked line for `owed`, `unread` and `unaskable` — `unbookedFacts` and `UNBOOKED_REASON` in `rules/release-view.ts`.
- The PR line for `open`, `unread` and `unaskable` — `prFacts` and `PR_REASON` in `rules/release-view.ts`.
- An extension's tab listing and the Delivery takeover of #4282 — `shownExtensions` and `deliveryTab` in `packages/board/src/app/lib/tab-renderers.ts`, `ExtensionTab` in `App.tsx`.
- An extension module with no `replaces`, or with a malformed one, loads and lists as before, and a module that fails to import is skipped and unlisted — `BoardExtensionModuleSchema`, `loadBoardExtensions` in `packages/board/src/server/extensions.ts`.
- `plot-ask.mjs merge` keeps refusing a release PR as `release-pr` — `mergeAt` in `workflows/merge.ts`, `handMerge` in `workflows/hand-merge.ts`.

### Open Questions

- [ ] `[question-plot-factory-adopts]` plot-factory's Delivery extension adds `replaces: ["release"]` in its own repository, once the declaration slice ships in a Plot release. That change is plot-factory's, outside this plan.

## Slices

### The section's fixes

- `bug/the-release-section-drops-the-hand-merge-and-the-repeat` — drop `merge` from `releaseViewOf` and the "Merge by hand" block, render no unbooked line where `unbooked` is `none`, and no PR line where `pr` is `none` <!-- builds: ReleaseView without a merge action --> → #4285

### The extension declares what it replaces

- `feature/an-extension-declares-what-it-replaces` — `replaces` on the extension module and the listing, `releaseSectionShown`, and the Planning tab's pointer in place of the section <!-- builds: releaseSectionShown, the rule that hides the Release section --> → #4286

## Notes

- Seen 2026-12-17 on the Planning tab, release PR #4262 (3.1.0).
- The fixes come first as one slice: both edit `rules/release-view.ts` and `ReleaseSection.tsx`, so two slices would conflict in the merge queue, and the fixes ship without a contract change.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 3,
  "questionHistory": [
    {"q": "Where does an extension declare that it replaces the Release view?", "a": "Module export", "category": "technical"},
    {"q": "What happens to an unknown name in replaces?", "a": "Ignore and log it", "category": "technical"},
    {"q": "What does the Planning tab show where the section was?", "a": "One-line pointer", "category": "ux"},
    {"q": "Does the section come back when the replacing client fails?", "a": "No, listing decides", "category": "ux"},
    {"q": "How are the slices cut?", "a": "Fixes first, as one slice", "category": "tradeOffs"},
    {"q": "What does the unbooked line show where nothing is owed?", "a": "Hide the line", "category": "ux"},
    {"q": "Where is replaces documented?", "a": "TSDoc on the schema only", "category": "domain"},
    {"q": "Which changeset level for the replaces slice?", "a": "minor", "category": "domain"},
    {"q": "How is the hiding proven?", "a": "Unit tests and one browser test", "category": "technical"},
    {"q": "Two extensions replace release: what does the pointer name?", "a": "The first in listing order", "category": "ux"}
  ],
  "deferredItems": [],
  "categoriesCovered": {
    "technical": {"stack": true, "architecture": true, "implementation": true},
    "domain": true,
    "ux": {"happyPath": true, "edgeCases": true, "errors": true, "accessibility": false},
    "nonFunctional": {"security": false, "performance": false, "scalability": false},
    "tradeOffs": true
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->

## Verification

- Claim-1 supported — A board extension module can export `replaces: ["release"]`. Where an installed extension declares it, the Planning tab shows "Release: on the <label> tab" with a link to that tab in place of the Release section. — 3 of 3 (behaviour, changelog, deliverable)
- Claim-2 supported — The Release section no longer shows a `plot-ask.mjs merge` command for the release PR, which that command refuses as `release-pr`. — 3 of 3 (behaviour, changelog, deliverable)
- Claim-3 supported — The Release section says "nothing is owed" once, under Book as Released, and "no release PR is open" once, under Approve release, where it said each twice. — 3 of 3 (behaviour, changelog, deliverable)
