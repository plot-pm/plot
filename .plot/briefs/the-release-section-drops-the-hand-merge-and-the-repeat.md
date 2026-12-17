## Implementation brief — the-release-section-yields-to-an-extension (slice: The section's fixes)

- **Plan (canonical):** `docs/plans/2026-12-17-the-release-section-yields-to-an-extension.md` on main
- **Approved:** 2026-12-17, Jan Wloka, plan-PR #4284 merged
- **Branch:** `bug/the-release-section-drops-the-hand-merge-and-the-repeat` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's usual PR review (`Review: pr`)

This slice is first. `feature/an-extension-declares-what-it-replaces` waits on it, because both slices edit `rules/release-view.ts` and `ReleaseSection.tsx`. This slice changes no extension contract.

### What to build

The Planning tab's Release section has three defects, seen on release PR #4262 (3.1.0). Fix all three in `releaseViewOf` and `ReleaseSection`.

1. **The hand merge always refuses.** The section shows "Merge by hand: `plot-ask.mjs merge 4262 <sha>`" and, under it, "plot-ask.mjs merge refuses a release PR as release-pr". Every PR this section shows is a release PR, and `mergeAt` (`packages/domain/src/workflows/merge.ts:386`) and `handMerge` (`workflows/hand-merge.ts:120`) refuse it as `release-pr`. Remove `merge` from `ReleaseView` (`mergeOf`, the `merge` field and its TSDoc in `packages/domain/src/rules/release-view.ts`) and remove the "Merge by hand" block from `packages/board/src/app/components/ReleaseSection.tsx` (the `release-section-merge-command` and `release-section-merge-reason` test ids). Update the component's TSDoc, which still says "three actions … and the hand merge command". The release PR merges only through Approve release.
2. **"nothing is owed" prints twice.** Where `unbooked` is `none`, the unbooked line prints `view.finish.reason` and the Book as Released caption prints the same text. Render no unbooked line (`release-section-unbooked`) where `view.unbooked.state` is `none`.
3. **"no release PR is open" prints twice.** Where `pr` is `none`, the PR line prints `view.approve.reason` and the Approve release caption prints the same text. Render no PR line where `view.pr.state` is `none`.

### Settled decisions — do not re-derive them

- **`unread` and `unaskable` keep their lines.** Each names a failed read that the person must see beside the action it disables. Hide only `none`. Absent is not false: a failed read must never render as an empty section.
- **The view states the choice as a fact.** `ReleaseView.unbooked` keeps `{ state: 'none' }` and `ReleaseView.pr` keeps `{ state: 'none' }`; the component decides nothing. This follows CLAUDE.md, *Every rendered state is a domain property*, and it is why the domain test can assert it without a browser.
- **No `merge` replacement.** Do not add a note, a link or a disabled button for the hand merge. The rejected alternative, keeping a disabled merge with its reason, repeats the problem: the reason is the only content and it is already true of every PR in this section.
- **Keep the other reasons and captions.** The disabled Approve release and Book as Released buttons keep their captions (`approveOf`, `finishOf`, `finishReason`). Those captions are the one place each reason appears after this change.
- **`plot-ask.mjs merge` keeps refusing a release PR as `release-pr`.** Do not touch `workflows/merge.ts` or `workflows/hand-merge.ts`.
- **No extension work here.** `replaces`, `releaseSectionShown` and the pointer belong to the second slice. Do not add them.

### Done when

The plan's `## Slices` entry for this branch is the specification. Tests to write, and what each catches:

- `packages/domain/test/release-view.test.ts`: replace the `releaseViewOf: the hand merge command` describe block (line 173 and following) with an assertion that the view has no `merge` key (`expect(view).not.toHaveProperty('merge')`). Without it, a revert of the removal passes every other test.
- Same file: `reading({ unbooked: 'none' })` gives `unbooked` `{ state: 'none' }` and `finish.reason` `nothing is owed`; `reading({ pr: 'none' })` gives `pr` `{ state: 'none' }` and `approve.reason` `no release PR is open`. These pin the facts the component hides.
- `packages/board/test/unit/release-section.test.ts`: the component renders the unbooked line for `owed`, `unread` and `unaskable` and no line for `none`; the same for the PR line with `open`, `unread`, `unaskable` and `none`. Without the `unread` and `unaskable` cases, an over-broad hide passes.
- `packages/board/test/integration/release-section.browser.test.ts:103` reads `release-section-merge-command`. Remove that assertion and assert the merge test ids are absent. Check that the file still passes unchanged otherwise.
- Add an `@plot-pm/board` **patch** changeset. Put the description first and the `bumps:` block last (`./scripts/check-changeset-packages.sh` refuses the other order). Add `plan: docs/plans/2026-12-17-the-release-section-yields-to-an-extension.md` inside the comment block.

Gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Do not commit `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. New helpers are arrow functions.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/release-view.ts`, `packages/domain/test/release-view.test.ts`, `packages/board/src/app/components/ReleaseSection.tsx`, `packages/board/test/unit/release-section.test.ts`, `packages/board/test/integration/release-section.browser.test.ts`, and one changeset.

The other slice, `feature/an-extension-declares-what-it-replaces`, owns `packages/board/src/contract/extension.ts`, `packages/board/src/server/extensions.ts`, `App.tsx`, `rules/release-section-shown.ts` and the stubbed-test counts in `stubbed-tests-start-no-board.test.ts`. It starts only after this slice merges. If you find something the plan did not anticipate, report it rather than improvising outside scope.
