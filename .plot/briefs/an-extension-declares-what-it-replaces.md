## Implementation brief — the-release-section-yields-to-an-extension (slice: The extension declares what it replaces)

- **Plan (canonical):** `docs/plans/2026-12-17-the-release-section-yields-to-an-extension.md` on main
- **Approved:** 2026-12-17, Jan Wloka, plan-PR #4284 merged
- **Branch:** `feature/an-extension-declares-what-it-replaces` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's usual PR review (`Review: pr`)

This slice is second. It waits on `bug/the-release-section-drops-the-hand-merge-and-the-repeat`, which merged as #4285 (2026-12-18). Cut from current `origin/main`: `ReleaseView` no longer has a `merge` field and the section no longer prints the repeated unbooked and PR lines.

### What to build

A board with the plot-factory Delivery extension installed shows the same release twice: on the extension's tab and in the Planning tab's Release section. Let an extension say that it owns the release view, and let the Planning tab then show one pointer line in place of the section.

1. **Contract** (`packages/board/src/contract/extension.ts`). Add an optional `replaces` to `BoardExtensionModuleSchema`, read as `z.unknown().optional()`, and add `replaces: z.array(z.string())` to `BoardExtensionListingSchema`. Document the field in the TSDoc of `BoardExtensionModuleSchema`: that TSDoc is the only documentation of the contract, and plot-factory reads it there. Write no separate contract document.
2. **Loader** (`packages/board/src/server/extensions.ts`). `loadRoot` normalises `replaces` into `LoadedExtension`, and `extensionListing` lists it. Keep each entry that is a string in `KNOWN_REPLACEABLE` (`['release']`, exact match, so `"Release"` is unknown). Drop every other entry and log `[board] board extension '<id>' replaces unknown view '<name>'; ignored`. Drop a value that is not an array whole and log `[board] board extension '<id>' replaces is not a list; ignored`. The extension loads in every case. Where a second loaded extension also replaces `release`, log `[board] board extension '<id>' also replaces 'release'; '<first id>' owns it`. A module that fails to import is still skipped and unlisted, so a broken extension never hides the section. The `takesOver` path replaces a loaded extension in place: the listing must carry the `replaces` of the extension that stays.
3. **Rule** (`packages/domain/src/rules/release-section-shown.ts`, new, exported from the rules index like its neighbours). `releaseSectionShown(listing)` takes the listing as plain values, or `null` while `/api/extensions` has not answered. It answers `{ show: 'section' }` for `null` and for a listing in which no entry's `replaces` holds `release`. It answers `{ show: 'pointer', id, label }` for the first entry in listing order whose `replaces` holds `release`.
4. **App** (`packages/board/src/app/App.tsx`, the `<ReleaseSection passkey={passkey} />` at about line 1654). Ask the rule with the `extensions` state, which holds the listing after `shownExtensions` filtered it, so the pointer names only a tab the app shows. For `section`, render `<ReleaseSection>` as before. For `pointer`, render one line `Release: on the <label> tab` whose link switches to the tab `id` through the same setter the tab bar uses. The line holds no release facts.

### Settled decisions — do not re-derive them

- **The declaration is a module export, not a `board-extension.json` key.** The file schema is `.strict()` and stays `{ module }`. A `replaces` key there would loosen the schema and split the description of one extension across two files.
- **A malformed `replaces` costs the declaration and never the extension.** The schema reads it as `unknown`. A typed field would turn a bad value into a skipped extension at `loadRoot` and take the whole Delivery tab with it, and an older board could not load an extension written for a newer one. Do not type the field in the schema.
- **An unanswered listing never hides the section.** `null` answers `section`. Absent is not false: a failed read must not remove the release view.
- **The listing decides alone.** Where the owning extension's client fails in the browser (a 500 on `client.js`, or a `mount` that throws), the section stays hidden: the extension's tab shows its own load error. Do not add a fallback that brings the section back, and do not read client state in the rule.
- **The pointer holds no release facts.** It cannot disagree with the extension's view. Do not copy the PR, the version or any state into it.
- **The decision is a domain rule, not a component test.** CLAUDE.md, *Every rendered state is a domain property*: the unit test asserts `releaseSectionShown`, and the browser test proves only that the pointer is seen.
- **No extension in this repository declares `replaces`.** `packages/board/src/extensions/delivery.ts` and `server/builtin-extensions.ts` stay unchanged. plot-factory adds `replaces: ["release"]` in its own repository after this ships in a Plot release (the plan's open question `question-plot-factory-adopts`, outside this plan).
- **Leave the Release section's own behaviour alone.** Its reads, its poll, Approve release, Book as Released and their reasons are kept behaviour of the plan. `plot-ask.mjs merge` keeps refusing a release PR as `release-pr`.

### Done when

The plan's `## Slices` entry and its *Tests* list are the specification. Tests to write, and what each catches:

- `packages/domain/test/release-section-shown.test.ts`: `null`, an empty listing, a listing with no `replaces`, one owner, two owners (the first in listing order wins). Without the `null` case, a failed read hides the release view. Without the two-owner case, the pointer can name the wrong tab.
- `packages/board/test/unit/board-extension.test.ts` (or a new loader test beside it): an unknown name, a non-string entry and a non-array value are each dropped and logged, and the extension still loads in each case. A second owner is logged. `"Release"` is dropped as unknown. Without the "still loads" assertion, a stricter schema passes.
- One stubbed browser test: with a listing that replaces `release`, the Planning tab shows the pointer and no `release-section` test id. Raise `EXPECTED_FILES` and `EXPECTED_TESTS` in `packages/board/test/integration/stubbed-tests-start-no-board.test.ts` by one each (the file's `EXPECTED_FILES = 118` and its history comment block), and add a history comment line for this test. A new file raises both; a test added to an existing file raises `EXPECTED_TESTS` only, so follow the file's own counting rule and check the real count.
- Add an `@plot-pm/board` **minor** changeset: it adds an optional field to the extension contract and changes no existing extension. Put the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh` refuses the other order). Add `plan: docs/plans/2026-12-17-the-release-section-yields-to-an-extension.md` inside the comment block.

Gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Do not commit `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. New helpers are arrow functions, and a TSDoc block states what an export does and how it fails, not the history of the decision.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/board/src/contract/extension.ts`, `packages/board/src/server/extensions.ts`, `packages/board/src/app/App.tsx` (the Release section's call site only), `packages/domain/src/rules/release-section-shown.ts` and its export, their tests, `packages/board/test/integration/stubbed-tests-start-no-board.test.ts` (the counts and one history line), and one changeset.

No other slice of this plan is in flight: the fixes slice merged as #4285. `GET /api/extensions` consumers other than `App.tsx` (`tab-renderers.ts`, `ExtensionTab.tsx`, the Delivery takeover of #4282) keep their behaviour. If you find something the plan did not anticipate, report it rather than improvising outside scope.
