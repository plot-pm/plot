## Implementation brief — the-release-section-yields-to-an-extension (slice: The section's fixes)

- **Plan (canonical):** docs/plans/2026-12-17-the-release-section-yields-to-an-extension.md on main
- **Approved:** 2026-12-17, Jan Wloka, plan-PR #4284 merged
- **Branch:** `bug/the-release-section-drops-the-hand-merge-and-the-repeat` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` status through the review app, as for every slice PR

This slice is first in heading order. `feature/an-extension-declares-what-it-replaces` waits on it, because both edit `rules/release-view.ts` and `ReleaseSection.tsx`. Do not start or touch that slice.

### What to build

The Planning tab's Release section (`packages/board/src/app/components/ReleaseSection.tsx`, view from `releaseViewOf` in `packages/domain/src/rules/release-view.ts`) has three defects, seen on release PR #4262 (3.1.0). Fix all three in this one branch.

1. **Drop the hand merge.** The section shows "Merge by hand: `plot-ask.mjs merge 4262 <sha>`" and, under it, "plot-ask.mjs merge refuses a release PR as release-pr". Every PR this section shows is a `changeset-release/` PR, and `mergeAt` (`workflows/merge.ts:386`) and `handMerge` (`workflows/hand-merge.ts:120`) refuse it as `release-pr`. The command always refuses. Remove the `merge` action from `ReleaseView` (`mergeOf`, the `merge` field and its TSDoc at `release-view.ts:74`, `:158-168`, `:205`) and the "Merge by hand" block from `ReleaseSection.tsx` (the `view.merge.*` lines, about 137-145). Fix the two comments that still name the hand merge: the component's header comment (`ReleaseSection.tsx:47-48`, "three actions") and the `releaseViewOf` TSDoc (`release-view.ts:181`). The release PR merges only through Approve release, which the section already shows with its disabled reason.
2. **One "nothing is owed".** Where `view.unbooked.state` is `none`, the section prints `view.finish.reason` in `release-section-unbooked` and the disabled Book as Released button's caption prints the same reason, so the text shows twice. Render no unbooked line for `none`. The button caption keeps the text.
3. **One "no release PR is open".** Where `view.pr.state` is `none`, the PR line prints `view.approve.reason` and the disabled Approve release caption prints it again. Render no PR line for `none`. The caption keeps the text.

Lead with the observed failure when you read the diff: one release PR, the same sentence twice in two places, and a command that cannot succeed. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**Hide the line, keep the caption.** The rejected alternatives were rewording the line or blanking the caption. The button is disabled and its caption is the only place the reason belongs next to the action it explains, so the caption stays and the duplicate line goes. The view states the choice as a fact: `ReleaseView.unbooked` keeps `{ state: 'none' }` and `ReleaseView.pr` keeps `{ state: 'none' }`. The component decides nothing new; it renders the line for every state but `none`. A unit test asserts the view, so no browser is needed to prove the decision (CLAUDE.md, *Every rendered state is a domain property*).

**`unread` and `unaskable` keep their lines.** Each names a failed read the person needs to see beside the action it disables. Hiding them would turn "the read failed" into silence. This holds for both the unbooked line and the PR line. Absent is not the same as false: a missing reading must never read as `none`.

**The `owed` unbooked line and the `open` PR line stay unchanged.** `unbookedFacts`, `UNBOOKED_REASON`, `prFacts` and `PR_REASON` in `rules/release-view.ts` are kept behaviour. The Approve release path (`approveOf`, `releaseApprovable`, `passkeyOriginReason`), Book as Released (`finishOf`, `finishReason`, `POST /api/release-finish`), the section's reads and its poll (`GET /api/release-view`, `RELEASE_SECTION_POLL_MS`) are untouched.

**Do not weaken the refusal.** `plot-ask.mjs merge` keeps refusing a release PR as `release-pr`. This slice removes an offer of the command. It changes no domain refusal, so `workflows/merge.ts` and `workflows/hand-merge.ts` stay out of the diff.

**Out of scope here:** the extension declaration, `replaces`, `releaseSectionShown` and the pointer. They belong to the second slice and need the contract change this slice avoids on purpose, so the fixes ship alone with a patch changeset.

### Done when

The plan's slice line is the specification: `merge` gone from `releaseViewOf` and the "Merge by hand" block, no unbooked line where `unbooked` is `none`, no PR line where `pr` is `none`. The assertions below exist because a naive change would pass without them:

- **`releaseViewOf` has no `merge` key** (`expect(view).not.toHaveProperty('merge')`). Deleting only the JSX leaves the dead action in the view and in `ReleaseView`'s type; this catches it.
- **`unbooked` is `{ state: 'none' }` with `finish.reason` equal to `nothing is owed`**, and **`pr` is `{ state: 'none' }` with `approve.reason` equal to `no release PR is open`.** Together they prove the caption still carries the text the line no longer repeats. A change that blanked the reason to hide the duplicate fails here.
- **The component renders `release-section-unbooked` for `owed`, `unread` and `unaskable` and not for `none`; it renders `release-section-pr` for `open`, `unread` and `unaskable` and not for `none`.** Asserting only the `none` case passes if the line was deleted for every state. This is the test that keeps the failed-read lines.
- **The caption text appears exactly once in the section** for each of the two `none` states. Count occurrences in the rendered text; `toContain` passes with two.

Existing tests that name the removed pieces must be rewritten, not deleted without a replacement: `packages/domain/test/release-view.test.ts:173-187` (the `releaseViewOf: the hand merge command` block), `packages/board/test/unit/release-section.test.ts:32-33` (asserts the command and `view.merge.reason`), and `packages/board/test/integration/release-section.browser.test.ts:103` (asserts `release-section-merge-command`). If a browser test needs a changed assertion, change it. Do not add a browser test: `EXPECTED_FILES` and `EXPECTED_TESTS` in `stubbed-tests-start-no-board.test.ts` count them, and this slice adds none.

Plus the repo gates. Add a changeset `.changeset/<slug>.md` with package `'@plot-pm/board'`, level `patch`, a description of at least 20 characters that states current behaviour, and no `bumps:` block (no skill changes). `./scripts/check-changeset-packages.sh` checks it. Do not commit `packages/board/dist` or the generated board artifact; `scripts/check-no-bundle-diff.sh` refuses a PR diff that carries one. Any function you write is an arrow. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List and run no full suite. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Run Node 26 (`nvm use`), and run `pnpm install` first if `node_modules` is missing.

### Scope guard

This branch owns `packages/domain/src/rules/release-view.ts`, `packages/board/src/app/components/ReleaseSection.tsx`, the three test files named above, and one changeset. The board's own view type file `packages/board/src/app/lib/release-view.ts` holds no `merge` reference as of dispatch; keep it out of the diff unless a type there fails to compile.

The only other branch in flight on this plan is `feature/an-extension-declares-what-it-replaces`, which waits on this one and holds nothing yet. No other plan's slice names the release view files at dispatch.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
