# Verify: the-release-section-yields-to-an-extension — BEHAVIOUR lens

Position: supported
Evidence: executed
Claim-1: supported
Claim-2: supported
Claim-3: supported

Pin tree: `.plot/state/verify/the-release-section-yields-to-an-extension/pin` at `5d1135cec`. Node v26.13.0, `PLOT_REPO_ROOT` and `PLOT_UNATTENDED` unset. No board server, browser test or e2e suite ran.

## Commands executed

1. `pnpm --filter @plot-pm/domain exec vitest run test/release-section-shown.test.ts test/release-view.test.ts` printed `Test Files 2 passed (2)`, `Tests 29 passed (29)`.
2. `pnpm --filter @plot-pm/board exec vitest run --project parallel test/unit/board-extension.test.ts test/unit/release-section.test.ts test/unit/tab-renderers.test.ts` printed `Test Files 3 passed (3)`, `Tests 37 passed (37)`.
3. A throwaway script, bundled with the pin's esbuild and run with node, imported the pin's source directly. It called `loadBoardExtensions` + `extensionListing` (`packages/board/src/server/extensions.ts`) over real extension modules on disk, `releaseSectionShown` (`packages/domain/src/rules/release-section-shown.ts`), `releaseViewOf` (`packages/domain/src/rules/release-view.ts`), and rendered `ReleaseSection` (`packages/board/src/app/components/ReleaseSection.tsx`) with `renderToStaticMarkup`. The scratch directory was removed afterwards; a copy of the script is at `/private/tmp/claude-501/s/202442875481/scratchpad/juror-behaviour-run.tsx`.

## Claim 1: `replaces: ["release"]` swaps the Release section for a pointer

Implementing hunks: `KNOWN_REPLACEABLE` and `knownReplaces` and the second-owner log in `packages/board/src/server/extensions.ts` (#4286), `replaces` in `BoardExtensionModuleSchema` and `BoardExtensionListingSchema` (`packages/board/src/contract/extension.ts`), `releaseSectionShown` (`packages/domain/src/rules/release-section-shown.ts`), and the `releaseShown.show === 'section' ? <ReleaseSection/> : <p data-testid="release-pointer">Release: on the <button onClick={() => onTab(releaseShown.id)}>{label}</button> tab</p>` branch in `packages/board/src/app/App.tsx` around line 1657, fed by `releaseSectionShown(extensions)` at line 976.

Script output (loader over real module files, then the rule over the loader's listing):

```
LOADER none {"listing":[],"shown":{"show":"section"},"logs":[]}
LOADER one owner {"listing":[{"id":"rel-a","label":"Releases A","client":false,"replaces":["release"]}],"shown":{"show":"pointer","id":"rel-a","label":"Releases A"},"logs":[]}
LOADER two owners {... "shown":{"show":"pointer","id":"rel-a","label":"Releases A"},"logs":["[board] board extension 'rel-b' also replaces 'release'; 'rel-a' owns it"]}
LOADER two owners reversed {... "shown":{"show":"pointer","id":"rel-b","label":"Releases B"},"logs":["[board] board extension 'rel-a' also replaces 'release'; 'rel-b' owns it"]}
LOADER non-array {"listing":[{"id":"odd","label":"Odd","client":false,"replaces":[]}],"shown":{"show":"section"},"logs":["[board] board extension 'odd' replaces is not a list; ignored"]}
LOADER Release+42 {"listing":[{"id":"caps",...,"replaces":[]}],"shown":{"show":"section"},"logs":["[board] board extension 'caps' replaces unknown view 'Release'; ignored","[board] board extension 'caps' replaces unknown view '42'; ignored"]}
RULE null {"show":"section"}
RULE empty {"show":"section"}
RULE no-replaces {"show":"section"}
RULE Release {"show":"section"}
```

Each edge case behaves as the contract states: no extension, a non-array value, an unknown name `Release` and a number each keep the section; the extension is still loaded; of two owners, the first in listing order owns the view and the second is logged. An extension with no client module still lists and points, and `App.tsx` line 1416 makes every listed extension a tab, so the pointer target exists.

Executed: loader, listing and rule. Read only: the pointer's JSX in `App.tsx` (the text "Release: on the … tab" and the `onTab(id)` link). Its one test, `test/integration/release-pointer.browser.test.ts`, is a browser test that the safety rules exclude, so the rendered pointer was not exercised by me.

## Claim 2: no `plot-ask.mjs merge` command for the release PR

Implementing hunks (#4285): `releaseViewOf` loses its `merge` action (the removed `command: \`plot-ask.mjs merge ${pr.number} ${pr.headSha}\`` and its `release-pr` reason in `packages/domain/src/rules/release-view.ts`), and `ReleaseSection.tsx` drops the third action and the `release-section-merge-command` element.

Script output:

```
VIEW none keys= pr,unbooked,approve,finish no-merge
HTML none ... plot-ask= 0 merge-cmd= 0
VIEW open keys= pr,unbooked,approve,finish no-merge
HTML open ... plot-ask= 0 merge-cmd= 0
VIEW owed keys= pr,unbooked,approve,finish no-merge
HTML owed ... plot-ask= 0 merge-cmd= 0
```

With an open release PR (number 42, head `abcdef1234567890`), the view has no `merge` key and the rendered markup contains no `plot-ask` string. Executed.

## Claim 3: "nothing is owed" and "no release PR is open" once each

Implementing hunk (#4285, `ReleaseSection.tsx`): the PR line renders only where `view.pr.state !== 'none'`, and the unbooked line only where `view.unbooked.state !== 'none'`. Before, both lines rendered unconditionally and fell back to `view.approve.reason` / `view.finish.reason`, which repeated the button caption.

Rendered markup for a reading with `pr: 'none'` and `unbooked: 'none'`: the facts `<div>` is empty, and each phrase appears as visible text exactly once, in `release-section-approve-reason` ("no release PR is open") under Approve release and `release-section-finish-reason` ("nothing is owed") under Book as Released. A naive tag-strip count printed 2 for each. The raw HTML shows that the second occurrence is the reason tooltip `<span role="tooltip" hidden="">`, which is hidden until hover or click and which existed before this change; the button's `title` attribute carries it too. The unit test's `textOf` removes hidden tooltips for the same reason. In the `open` case "no release PR is open" counts 0, and in the `owed` case "nothing is owed" counts 0, so neither phrase leaks into the other state. Executed.

## Executed versus read

- Executed: domain unit tests (29 passed), board unit tests (37 passed), and a scratch script that ran the real loader over on-disk extension modules, the rule, the view function and a static render of `ReleaseSection` with my own inputs.
- Read only: the `App.tsx` pointer branch and its `onTab` link (claim 1's UI half), and the PR diffs for the removed code.
