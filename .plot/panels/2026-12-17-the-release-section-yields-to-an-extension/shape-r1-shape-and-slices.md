# Shape and slices — round 1

Position: amend
Shape: I

The plan adds one optional field to an existing extension contract, one pure rule over a listing the app already fetches, one line of UI, and removes one block and one line from an existing section. No layer holds an expert-level problem: the interface change is one optional export, the rule has five cases, and nothing is stored. Two slices, which is what an I plan expects.

## 1. Feature Overlap

The Kept behaviour list covers what the slices touch, with one exception.

- `BoardExtensionModuleSchema` (`packages/board/src/contract/extension.ts:68-76`) is a non-strict `z.object`, so today a module that exports any `replaces` value loads: Zod strips the unknown key. After the declaration slice, the plan says the schema "accepts any lower-case name". A value that is not an array of lower-case strings (`replaces: "release"`, `replaces: ["Release"]`) then fails `BoardExtensionModuleSchema.parse` in `loadRoot` (`packages/board/src/server/extensions.ts:132`), and the loader skips the whole extension (`extensions.ts:179-182`). That changes existing load behaviour, the Kept list does not name it, and it contradicts the plan's own reason for ignoring unknown names ("one unknown word would have cost the whole Delivery tab"). Amend: state what a malformed `replaces` does — either the schema reads `replaces` leniently (drop and log non-conforming entries, as for unknown names) or the plan names the skip as intended.
- `App.tsx:447` stores `shownExtensions(list, …)`, the filtered listing, in `extensions`, not the raw listing. "Reads the rule from the same listing `shownExtensions` already reads" can mean either. The difference matters only for a `delivery` entry with no client, which `shownExtensions` (`tab-renderers.ts:85-91`) drops; a pointer must name a tab the app shows. Amend: say the rule reads the filtered `extensions` state.
- The fixes slice: `mergeOf` (`packages/domain/src/rules/release-view.ts:158-170`) and the merge row (`ReleaseSection.tsx:137-145`) are the only readers of `merge`; the PR line (`ReleaseSection.tsx:109-120`) already shows `approve.reason` when no PR is open, so removing the merge row loses no fact. Existing tests assert the merge command (`packages/domain/test/release-view.test.ts:173-186`, `packages/board/test/unit/release-section.test.ts:32-33`, `packages/board/test/integration/release-section.browser.test.ts:103`); removing them is implied by the slice and not a kept behaviour.

## 2. Behaviour-slicing symmetry

Failures named: unanswered listing (section shows), import failure (unlisted, section shows), client failure (section stays hidden, extension tab shows its error), unknown name (dropped, logged, extension loads), two owners (first wins, logged), `unread`/`unaskable` (unbooked line kept). Input against output: the pointer's link switches to the extension tab; the reverse — the extension uninstalled — returns the section through the same rule on the next listing. Missing: the output for a malformed `replaces` value (see check 1). Observation outside this plan: where no release PR is open, the PR line prints `approve.reason` (`ReleaseSection.tsx:118`) and the Approve button caption prints the same reason, the same repeat the plan fixes for "nothing is owed".

## 3. Scattered Slices

Changelog item 1 (pointer) maps to `feature/an-extension-declares-what-it-replaces`; items 2 (no hand merge) and 3 (one "nothing is owed") map to `bug/the-release-section-drops-the-hand-merge-and-the-repeat`. The loader logs, the listing field, the rule and the stubbed browser test all sit in the second slice. No scenario maps to no slice.

## 4. Feature Gap

Each scenario starts from an existing element: the Release section (`ReleaseSection.tsx`), `releaseViewOf` (`release-view.ts`), the extension module schema and `extensionListing` (`extensions.ts:199-200`), and the tab setter in `App.tsx`. No scenario names only new elements.

## 5. Obfuscated Slices

The duplicate-builds report is empty. The two `builds:` values name different elements ("ReleaseView without a merge action"; "releaseSectionShown"). The fixes slice also changes the unbooked line, which its `builds:` value does not name, but no other slice builds it. No near-identical builds.

## 6. Groundwork first

Not applicable: shape is I.

## 7. Tracer first

Not applicable: shape is I.

## Executed versus read

Executed: `wc`, `grep` and `sed` over the files named above to read them. No test, build or bundle was run. Everything else in this verdict is from reading the blind plan and the code.
