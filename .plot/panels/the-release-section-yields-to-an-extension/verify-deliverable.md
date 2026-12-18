# Verify: the-release-section-yields-to-an-extension — DELIVERABLE lens

Position: supported
Evidence: executed
Claim-1: supported
Claim-2: supported
Claim-3: supported

## Claim 1 — `replaces: ["release"]` and the Planning tab pointer

Every Design deliverable appears in the #4286 diff:

- Schema and TSDoc: `packages/board/src/contract/extension.ts` hunk `@@ -73,6 +82,7` adds `replaces: z.unknown().optional()` to `BoardExtensionModuleSchema`. The TSDoc hunk `@@ -64,6 +64,15` documents `replaces`, the one known view `release`, exact matching, first-owner-wins, and the rule that a malformed value never skips the extension. `BoardExtensionListingSchema` gains `replaces: z.array(z.string())` (`@@ -82,6 +92,8`).
- Loader: `packages/board/src/server/extensions.ts` adds `KNOWN_REPLACEABLE = ['release']` and `knownReplaces`. `knownReplaces` logs `replaces is not a list; ignored` and `replaces unknown view '<name>'; ignored` with the exact wording the plan gives. `loadRoot` sets `replaces: knownReplaces(...)`. `loadBoardExtensions` logs `also replaces '<view>'; '<first>' owns it`. `extensionListing` adds `replaces: [...e.replaces]`, so `GET /api/extensions` lists the field.
- Domain rule: the new file `packages/domain/src/rules/release-section-shown.ts` returns `section` for `null` or where no entry replaces `release`, and `pointer {id,label}` for the first owner. `package-entry.ts` exports it.
- View: `packages/board/src/app/App.tsx` calls `releaseSectionShown(extensions)`. In the pin, `extensions` is set through `setExtensions(shownExtensions(...))` at App.tsx:448, as the plan requires. App.tsx renders `ReleaseSection` for `section`, and for `pointer` it renders `data-testid="release-pointer"` with "Release: on the {label} tab". The label control calls `onTab(releaseShown.id)`, the same setter the Views nav uses (App.tsx:1421).
- Tests: domain `release-section-shown.test.ts` covers null, empty, no replaces, one owner and two owners. Board `board-extension.test.ts` covers an unknown name, a name in another case, a non-string entry, a non-list value, a second owner and a same-id takeover. The browser test `release-pointer.browser.test.ts` is new. `EXPECTED_FILES` rises from 118 to 119 and `EXPECTED_TESTS` from 827 to 828, each with a history comment.
- Changeset: `.changeset/an-extension-declares-what-it-replaces.md` is an `@plot-pm/board` minor.

Refutation attempt: the "link" is a `<button>`, not an `<a>`. The plan defines the link by what it does: it switches the tab through the same setter as the tab bar. The button does that, so this does not refute the claim. A load-failed module is still skipped and unlisted, because `loadRoot` was not changed in that path.

## Claim 2 — no `plot-ask.mjs merge` command

#4285 makes these changes:

- `packages/domain/src/rules/release-view.ts` removes the `merge` field from `ReleaseView`, removes `mergeOf`, and removes `merge: mergeOf(reading)` from `releaseViewOf`.
- `ReleaseSection.tsx` removes the "Merge by hand" block (`release-section-merge-command` and `-merge-reason`).
- The tests assert `not.toHaveProperty('merge')` (domain) and `not.toContain('plot-ask.mjs')` (unit and browser).

A grep of the pin for `Merge by hand` and `plot-ask.mjs merge` finds no match under `packages/board/src` outside `server/entry/main.ts`. `main.ts` is the CLI itself and is not the section.

## Claim 3 — each absence stated once

In #4285, `ReleaseSection.tsx` wraps the PR line in `view.pr.state !== 'none'` and the unbooked line in `view.unbooked.state !== 'none'`. Lines in the `unread` and `unaskable` states keep their text. The unit tests in `release-section.test.ts` count each phrase in the reader-visible text and assert exactly 1, located in the `release-section-approve-reason` caption and in the `release-section-finish-reason` caption. The domain test asserts `pr` and `unbooked` are `{state:'none'}`, with the approve reason "no release PR is open" and the finish reason "nothing is owed". The changeset `.changeset/the-release-section-drops-the-hand-merge-and-the-repeat.md` is an `@plot-pm/board` patch.

## Missing deliverables

None found. Every item in the Design section, the Tests list and the Changesets list has a hunk in #4285 or #4286. The open question about plot-factory adoption is out of scope by the plan's own statement.

## Executed versus read

EXECUTED in the pin (Node v26.13.0):
- `pnpm --filter @plot-pm/domain exec vitest run test/release-section-shown.test.ts test/release-view.test.ts`: 2 files, 29 tests passed.
- `pnpm --filter @plot-pm/board exec vitest run --project parallel test/unit/board-extension.test.ts test/unit/release-section.test.ts test/unit/tab-renderers.test.ts`: 3 files, 37 tests passed.
- The greps of the pin described above.

READ only:
- The `gh pr diff` output of #4285 and #4286.
- App.tsx wiring (lines 257, 448, 976, 1421).
- The browser test `release-pointer.browser.test.ts`. It was not run, because the brief forbids browser tests, so the rendered pointer in a real page is read, not observed.
