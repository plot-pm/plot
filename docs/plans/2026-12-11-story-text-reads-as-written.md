# Story text reads as written

> The story parser strips quotes from a prose objective and from a title with inner quotes, and keeps YAML escapes in the text; the story modal prints `created` and `updated` raw; and the archived-story read has no test through `buildBoard`, disagrees on what archived means between its two paths, and carries a stale comment, a function declaration and a position-keyed test stub. One slice makes each of these read as the file states it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1829
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4168 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/story-text-reads-as-written`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- `unquoteScalar` strips a surrounding quote pair only where no other quote of the same kind sits inside the value, and decodes `''` in a single-quoted and `\"` and `\\` in a double-quoted scalar.
- The objective keeps its quotes where they do not form one pair around the whole text; the title and the dates use the YAML rule.
- The story modal shows `created` and `updated` through `storyDateText`, with the stated value in the element's title, and leaves out a value `Date` cannot parse, as the card does.
- The ref path and the working-tree walk agree on which story files are archived.
- A `buildBoard` test proves `archivedStories` reaches the payload from a declared `Story directory`.

<!-- Board impact: the story card and modal change their text for a quoted or escaped field and for the dates; the payload shape, the plan format, the template, the helper scripts and the `docs/plans` layout do not change. -->

## Motivation

Tracking issue #1829 lists two members for this scope: #1768 (review of PR #1764: MEDIUM 1, LOW 2) and #1655 (follow-up from the review of #1654). Both are closed in favour of #1829.

Verified on `origin/main` at `eea256a2d` on 2026-12-11. Each finding below was re-read; line numbers moved because the parser now lives in the domain.

- **#1768 M1 holds.** `storyRecordOf` (`packages/domain/src/rules/story-record.ts:104`) calls `unquoteScalar` on the whole `## Objective` section. `unquoteScalar` (`:15-21`) checks the first and the last character only, so the prose `"Fast" beats "perfect"` reads `Fast" beats "perfect`. The title (`:84`) reads the same way for `title: "a" and "b"`.
- **#1768 L2 holds.** `unquoteScalar` keeps `''` in `'It''s done'` and the backslashes in `"a \"b\""`.
- **#1768 modal dates hold.** `packages/board/src/app/components/StoryModal.tsx:305-306` prints `story.created` and `story.updated` raw. The card uses `storyDateText` (`packages/domain/src/rules/story-date.ts`) and leaves out an unparseable value.
- **#1768 L3 is outside this slice.** `unquoteScalar` is re-exported at `board.ts:2138` as a one-line alias, and the domain already owns it; the export is left for #1829's own follow-up.
- **#1655 M1 holds.** `packages/board/test/unit/archived-stories.test.ts` calls `collectArchivedStories` and `collectStories` and never `buildBoard`; deleting the `storyCardsOver(..., true, ...)` call at `board.ts:3553` fails no test.
- **#1655 L2 holds.** `refStoriesIn` (`board.ts:2274`) takes any `STORY-*.md` with an `archived` segment at any depth. The walk (`board.ts:2299-2335`) reads only `<storyDir>/archived/<slug>/STORY-*.md`.
- **#1655 L3 holds.** The comment at `board.ts:2272-2273` says `archived` is skipped on both paths; the ref path now keeps them when `archived` is true.
- **#1655 L4 holds.** `collectStories` and `collectArchivedStories` (`board.ts:2205-2232`) are `function` declarations.
- **#1655 L5 holds.** The `refsWith` stub in `archived-stories.test.ts:19-27` pairs shas with contents by position.
- **#1655 L1 no longer holds.** `buildBoard` now reads the ref listing once and splits it with `refStoriesIn(storyFiles, false)` and `refStoriesIn(storyFiles, true)` (`board.ts:2823`); the working-tree walk reads `archived/` only. Dropped.
- **#1655 payload and `resolveStoryFile` notes** are observations for a later slice and change no code here.

## Design

### Approach

- **`[decision-yaml-rule]` `unquoteScalar` follows the YAML rule in `packages/domain/src/rules/story-record.ts`.** It strips the surrounding pair only where the inner text holds no unescaped quote of the same kind, so `"Fast" beats "perfect"` is not one scalar and stays whole. Inside a stripped single-quoted value it decodes `''` to `'`. Inside a stripped double-quoted value it decodes `\"` to `"` and `\\` to `\`. Its TSDoc states these rules and the failure case, in arrow form.
- **`[decision-objective-strip-only]` The objective is prose, so it takes the pair-strip and no decoding.** A new `unquoteProse` strips one pair only where the whole objective is one quoted run with no same-kind quote inside, and decodes nothing, because prose has no escapes. `storyRecordOf` calls it for the objective and `unquoteScalar` for `title`, `created`, `updated` and the issue fields.
- **`[decision-modal-dates]` The modal shows the card's text for dates.** The modal calls `storyDateText(story.created, now)` and `storyDateText(story.updated, now)`, puts the stated value in the element's `title`, and renders nothing for a `null` answer. The decision stays in the domain; the component renders the answer.
- **`[decision-one-archived-rule]` One predicate says what an archived story file is.** A domain rule `isArchivedStoryPath(relPath, storyDir)` matches `^<storyDir>/archived/[^/]+/STORY-[^/]+\.md$` and `refStoriesIn` calls it for both the archived and the live side. The walk keeps its directory read, which finds the same files. The comment at `board.ts:2272` states the rule.
- **`[decision-arrows]` `collectStories` and `collectArchivedStories` become arrows, and the `archived-stories` test stub looks each sha up in a map.** CLAUDE.md scopes the arrow rule to code a change writes; both wrappers are rewritten here because their bodies change with the predicate's call site.
- **`[decision-build-board-test]` One `test/unit` test calls `buildBoard`.** It follows `build-board-wires-the-default-branch-reading.test.ts`: a fixture with `Story directory: work/stories` and `work/stories/archived/old/STORY-old.md`, asserting `board.archivedStories` holds `old` and `board.stories` does not.

### Open Questions

- [ ] `[question-unparseable-date]` The modal leaves out a date `Date` cannot parse, so a typo such as `2026-13-45` shows nothing. The stated value stays in the file. Recommendation: show nothing, as the card does, and keep the modal and the card in step.
- [ ] `[question-live-path-depth]` `isArchivedStoryPath` makes a live story at `<storyDir>/<slug>/STORY-<slug>.md` the only live shape on the ref path, as it is on the walk. A file at deeper depth is read today and would be dropped. Recommendation: count the stories on this repository's ref in the slice and keep the walk's shape if the count differs.
- [ ] `[question-quote-in-prose]` A prose objective `"Done." She said "stop."` has quotes at both edges and inside. Recommendation: keep it whole, by the same no-inner-quote rule.

## Slices

### The story text reads as the file states it

- `bug/story-text-reads-as-written` — `unquoteScalar` follows the YAML rule, the objective takes `unquoteProse`, the modal shows the dates through `storyDateText`, one predicate decides what is archived, and `buildBoard` has a test for `archivedStories` <!-- builds: unquoteScalar and unquoteProse in packages/domain/src/rules/story-record.ts, isArchivedStoryPath in packages/domain/src/rules, refStoriesIn and the arrow form of collectStories and collectArchivedStories in packages/board/src/server/board.ts, the dates block of packages/board/src/app/components/StoryModal.tsx, the changeset --> <!-- tests: tests that fail before the change. packages/domain/test: unquoteScalar returns `Fast" beats "perfect` unchanged for `"Fast" beats "perfect"`, decodes `'It''s done'` to `It's done` and `"a \"b\""` to `a "b"` (fails before: the first returns the mangled text); storyRecordOf keeps the objective `"Fast" beats "perfect"` whole and strips one pair from `"Fast beats perfect"`; isArchivedStoryPath accepts `docs/stories/archived/x/STORY-x.md` and refuses `docs/stories/x/archived/STORY-x.md` (fails before: the export is missing). packages/board/test/unit/story-modal-markdown.test.ts or a sibling: the modal renders `today` or `3 weeks ago` for a parseable `created`, the stated value in the title, and no `Invalid Date` or raw string for an unparseable one (fails before: the raw string renders). packages/board/test/unit/archived-stories.test.ts: the ref path drops a file at `docs/stories/x/archived/STORY-x.md` the walk never reads, and the stub looks each sha up in a map. A new buildBoard test: archivedStories holds `old` and stories does not, for `Story directory: work/stories` (fails before: no test holds the wiring) --> → TBD → #4178

## Notes

Created on 2026-12-11 from issue #1829, members #1768 and #1655. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the parser, the modal and the archived read share the story fixtures, and each part is small.

Findings left out on purpose: #1768 L3 (the board's `unquoteScalar` alias) and #1655 L1 (no longer holds).

**Docs to update:** the TSDoc of `unquoteScalar`, `unquoteProse` and `isArchivedStoryPath`; a board changeset (`'@plot-pm/board': patch`).

**Proposed MoSCoW tier:** Should.
