# Verify — CHANGELOG lens

Position: supported
Evidence: executed
Claim-1: supported
Claim-2: supported
Claim-3: supported

## Claim 1 — `replaces: ["release"]` and the pointer line

- `packages/board/src/contract/extension.ts` (#4286, hunk `@@ -73,6 +82,7`): `BoardExtensionModuleSchema` gains `replaces: z.unknown().optional()`; `BoardExtensionListingSchema` gains `replaces: z.array(z.string())`. TSDoc block added at `@@ -64,6 +64,15`.
- `packages/board/src/server/extensions.ts` (#4286): `KNOWN_REPLACEABLE = ['release']`, `knownReplaces()` drops and logs a non-array (`replaces is not a list; ignored`) and each unknown entry (`replaces unknown view '<name>'; ignored`); `loadRoot` passes it through; the second-owner log `also replaces 'release'; '<first>' owns it`; `extensionListing` emits `replaces`.
- `packages/domain/src/rules/release-section-shown.ts` (new): `null` and no-owner listings answer `section`; the first owner in listing order answers `pointer {id,label}`.
- `packages/board/src/app/App.tsx` (pin :257, :448, :976, #4286 hunk `@@ -1650,8 +1653,23`): `extensions` state is `null` until read and holds the `shownExtensions` result; for `pointer` it renders `<p data-testid="release-pointer">Release: on the <button onClick={() => onTab(id)}>{label}</button> tab</p>` instead of `<ReleaseSection>`.
- Browser test `release-pointer.browser.test.ts:36` asserts the text `Release: on the Shipping tab` (read, not run).
- Refutation attempts: a malformed value skipping the extension (no — `z.unknown()`), a failed listing hiding the section (no — `null` answers `section`), an exact-text mismatch (no). Not refuted.

## Claim 2 — no `plot-ask.mjs merge` command for the release PR

- `packages/domain/src/rules/release-view.ts` (#4285): `merge` removed from `ReleaseView`, `mergeOf` deleted, `merge: mergeOf(reading)` removed from `releaseViewOf`.
- `packages/board/src/app/components/ReleaseSection.tsx` (#4285): the "Merge by hand" `<div>` with `release-section-merge-command` / `-merge-reason` removed.
- `grep "plot-ask.mjs merge|Merge by hand"` over `packages/board/src` and `release-view.ts` in the pin finds only `server/entry/main.ts` (the CLI itself), nothing in the app. Not refuted.

## Claim 3 — each absence stated once

- `ReleaseSection.tsx` (#4285, hunk `@@ -106,43 +107,38`): the PR line renders only for `view.pr.state !== 'none'` and the unbooked line only for `view.unbooked.state !== 'none'`; `unread`/`unaskable` keep their lines.
- The disabled captions come from `ActionButton` (pin `ReleaseSection.tsx:41`, `data-testid={`${testId}-reason`}`) with `testId` `release-section-approve` / `release-section-finish` (:139–140), so "no release PR is open" sits under Approve release and "nothing is owed" under Book as Released.
- Unit tests `release-section.test.ts` count each phrase exactly once in the visible text (closed tooltips stripped). Not refuted.
- Edge, not a refutation: where the board's `WriteBlock` context is non-null, `ActionButton` (:20) shows the block reason in place of the action reason, so with `pr`/`unbooked` = `none` the absence is stated zero times in that state. Before #4285 the fact line still stated it. Narrow, pre-existing override; worth a LOW follow-up at most.

## Changelog / changeset vs code

- Plan `## Changelog` — three bullets match the three claims and the diffs. One wording nuance: "with a link to that tab" is implemented as a `<button>` that calls `onTab(id)` (no `href`), not an anchor. Behaviour matches (switches tab); the element is not literally a link.
- `.changeset/the-release-section-drops-the-hand-merge-and-the-repeat.md` — `'@plot-pm/board': patch`, as the plan states. Text ("offers no hand merge … states … once, in the caption of the disabled button") matches #4285.
- `.changeset/an-extension-declares-what-it-replaces.md` — `'@plot-pm/board': minor`, as the plan states. Text matches #4286: `replaces` is a list, one known view `release`, pointer line in place of the section, `GET /api/extensions` lists `replaces`, the loader drops and logs an unknown name or a non-list without skipping the extension. It omits the exact "Release: on the <label> tab" wording and the first-owner rule, which is an omission, not a misdescription.
- Both changesets put the description before the `plan:` block, as `check-changeset-packages.sh` requires.
- Nothing promised that was not built; nothing built that the notes misdescribe.

## Executed vs read

EXECUTED (pin at 5d1135cec, Node v26.13.0):
- `pnpm --filter @plot-pm/domain exec vitest run test/release-section-shown.test.ts test/release-view.test.ts` — 2 files, 29 tests passed.
- `pnpm --filter @plot-pm/board exec vitest run --project parallel test/unit/release-section.test.ts test/unit/board-extension.test.ts` — 2 files, 32 tests passed.
- `grep` for `plot-ask.mjs merge` / `Merge by hand` over the pin's board app and release-view rule; `git status` on the pin afterwards was clean.

READ ONLY:
- `gh pr diff 4285`, `gh pr diff 4286`, `gh pr view` file lists; the plan; pin `App.tsx`, `ReleaseSection.tsx`, `release-pointer.browser.test.ts` (browser test not run, per the safety rule); the two changesets.
