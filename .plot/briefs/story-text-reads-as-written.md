## Implementation brief — story-text-reads-as-written

- **Plan (canonical):** `docs/plans/2026-12-11-story-text-reads-as-written.md` on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4168 merged
- **Branch:** `bug/story-text-reads-as-written` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is reviewed by the review app
- **Ordering:** the plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

Five defects in how the board reads a story, fixed in one branch because they share the story fixtures. The observed failure: the prose objective `"Fast" beats "perfect"` renders as `Fast" beats "perfect`, because `unquoteScalar` (`packages/domain/src/rules/story-record.ts:15`) checks the first and the last character only. The same function keeps `''` in `'It''s done'` and keeps the backslashes in `"a \"b\""`. The story modal (`packages/board/src/app/components/StoryModal.tsx`, the dates block near line 305) prints `story.created` and `story.updated` raw, where the card goes through `storyDateText` (`packages/domain/src/rules/story-date.ts`). The archived-story read has no `buildBoard` test, disagrees between its ref path and its walk on what archived means, and carries a stale comment (`board.ts` near 2272), two `function` declarations and a position-keyed test stub.

The plan is canonical; this brief is orientation. Line numbers in the plan are from `eea256a2d` and have moved by one or two lines; search by name.

### Decisions the plan settles — do not re-derive them

- **`unquoteScalar` follows the YAML rule.** It strips the surrounding pair only where the inner text holds no unescaped quote of the same kind. A value that fails this test stays whole. Inside a stripped single-quoted value it decodes `''` to `'`. Inside a stripped double-quoted value it decodes `\"` to `"` and `\\` to `\`. A first-and-last-character check cannot tell `"a" and "b"` (two scalars, invalid as one) from `"a b"`, which is the measured failure.
- **The objective is prose and gets `unquoteProse`, not `unquoteScalar`.** It strips one pair where the whole text is one quoted run with no same-kind quote inside, and decodes nothing. Prose has no escapes, so decoding `\\` there would corrupt a path or a regex in an objective. `storyRecordOf` calls `unquoteProse` for the objective and `unquoteScalar` for `title`, `created`, `updated` and the issue fields.
- **The modal dates decide in the domain.** The modal calls `storyDateText(story.created, now)` and `storyDateText(story.updated, now)`, puts the stated value in the element's `title`, and renders nothing for a `null` answer. Do not compute the text in the `.tsx`: a view state decided in a component needs a browser to test (CLAUDE.md, *Every rendered state is a domain property*).
- **One predicate says what an archived story file is.** A domain rule `isArchivedStoryPath(relPath, storyDir)` matches `^<storyDir>/archived/[^/]+/STORY-[^/]+\.md$`. `refStoriesIn` calls it for both the archived and the live side. The working-tree walk keeps its directory read, which finds the same files. Update the stale comment at `board.ts` near 2272 to state the rule.
- **Arrows.** `collectStories` and `collectArchivedStories` become arrow functions, because their bodies change. Do not convert their neighbours (the unit is the function, not the file). The `refsWith` stub in `archived-stories.test.ts` looks each sha up in a map instead of pairing by position.
- **One `buildBoard` test.** Follow `build-board-wires-the-default-branch-reading.test.ts`: a fixture with `Story directory: work/stories` and `work/stories/archived/old/STORY-old.md`, asserting `board.archivedStories` holds `old` and `board.stories` does not. Deleting the `storyCardsOver(..., true, ...)` call in `buildBoard` must fail it; check that by deleting the call once.
- **Left out on purpose:** #1768 L3 (the board's one-line `unquoteScalar` alias at `board.ts` near 2138, for #1829's own follow-up) and #1655 L1 (no longer holds). Do not touch them.

### Open questions — resolve as the plan recommends

1. **Unparseable date (`2026-13-45`):** the modal shows nothing, as the card does. The file keeps the stated value.
2. **Live path depth:** `isArchivedStoryPath` makes `<storyDir>/<slug>/STORY-<slug>.md` the only live shape on the ref path, as on the walk. Before you commit that, count the stories on this repository's ref whose live file sits at another depth. If the count is above zero, keep the walk's shape and report the count in the PR body.
3. **Quotes in prose:** `"Done." She said "stop."` stays whole, by the same no-inner-quote rule.

### Done when

The plan's slice `tests:` comment is the specification. The assertions that exist because a naive implementation passes without them:

- `unquoteScalar('"Fast" beats "perfect"')` returns the input unchanged. A naive fix that only decodes escapes still strips the outer pair and passes every other case.
- `storyRecordOf` keeps the objective `"Fast" beats "perfect"` whole and strips one pair from `"Fast beats perfect"`. This catches an implementation that fixes `unquoteScalar` and leaves the objective calling the old path.
- `isArchivedStoryPath` refuses `docs/stories/x/archived/STORY-x.md`. The old ref path accepted any depth; this catches a predicate that only tests for an `archived` segment.
- The modal test asserts no `Invalid Date` and no raw string for an unparseable `created`. It catches a render of `new Date(...)` output.
- The `buildBoard` test names `archivedStories` in the payload, which no current test does.

Plus the repo gates: write a board changeset (`'@plot-pm/board': patch`, description first, `bumps:` block last, at least 20 characters, run `./scripts/check-changeset-packages.sh`). Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Update the TSDoc of `unquoteScalar`, `unquoteProse` and `isArchivedStoryPath`: state what each does, its parameters, its return and its failure case, in factual form with no history.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/story-record.ts`
- `packages/domain/src/rules/` (new `isArchivedStoryPath` file and its export)
- the matching `packages/domain/test` files
- `packages/board/src/server/board.ts` (`refStoriesIn`, `collectStories`, `collectArchivedStories`, the comment near 2272 only)
- `packages/board/src/app/components/StoryModal.tsx` (the dates block)
- `packages/board/test/unit/archived-stories.test.ts`, the modal test and the new `buildBoard` test
- one changeset in `.changeset/`

No other slice of this plan is in flight. At dispatch, `origin` carried no other `bug/story*` or `feature/story*` branch. `board.ts` is large and shared: keep the diff to the functions named above, and report anything else you find rather than improvising outside scope.
