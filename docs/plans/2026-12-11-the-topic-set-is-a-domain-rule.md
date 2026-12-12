# The topic set is a domain rule

> The Discovery tag cloud's topic set is computed by `extractTopics` in the board server and built twice per `/api/board` answer; it moves into `@plot-pm/domain` as arrow functions with unit tests, takes the untruncated story objective, and is built once per board build.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1829
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4169 merged
- **Started:** 2026-12-11, Jan Wloka, `feature/the-topic-set-is-a-domain-rule`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- The topic set (`extractTopics` and its helpers) is a domain rule in `packages/domain/src/rules/`, written as arrow functions with unit tests. `packages/board/src/server/topics.ts` is removed.
- The topic text of a story reads the whole objective, not its 200-character card cut.
- `/api/board` builds the topic set once per answer, with the tickets folded in where the issue cache exists and stories alone where it does not.
- A board test holds the wiring: the topic set reaches the answer with ticket keys that equal ticket lane row ids, and falls back to stories alone with no issue cache.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The Discovery tag cloud shows the same chips for the same estate; a story whose objective runs past 200 characters can add topics from its later text. -->

## Motivation

Issue #1829 tracks the open findings of the Discovery and Planning lane reviews. Its member #1700 is the review of PR #1699 (the Topics slice of `docs/plans/2026-10-14-the-discovery-tag-cloud-is-built.md`). The plan said "one pure domain function computes the topic set"; the code that shipped keeps it in the board. This plan takes findings M1, M3, L1 and L3 of #1700. M2, M4 and L2 are not in scope (see below).

Verified on `origin/main` at `eea256a2d` on 2026-12-11. Line numbers have moved since the review:

- **M1 holds.** `extractTopics` lives in `packages/board/src/server/topics.ts`. Its helpers `extractCompounds`, `extractBigrams`, `keywordsFromSlug`, `termsFromStory` and `termsFromTicket` are `function` declarations. `storyTopicInput` in `packages/board/src/server/board.ts:2487` is a `function` declaration. `packages/domain/src/rules/` has `lanes-for-topic.ts`, which consumes a selected topic, and no rule that builds one. The only test is `packages/board/test/unit/the-topics-name-their-tickets.test.ts`, which imports from the server file.
- **M3 holds.** `parseStoryRecord` (`packages/domain/src/rules/story-record.ts:105`) sets `objective` to `truncated(..., 200)` and `design` to the whole section. `storyTopicInput` joins `s.objective` and `s.design`, so the topic text carries 200 characters of the objective and all of the design section.
- **L1 holds.** `boardState` computes `topics: extractTopics(stories.map(storyTopicInput))` at `board.ts:3665`, and `packages/board/src/server/controllers/board-answer.ts:120` computes the topic set again with tickets whenever `ticketData` exists, and replaces the first result.
- **L3 holds.** No test covers the wiring in `board-answer.ts`, including the stories-only fallback where `ticketLaneData` answers `null`.

Dropped as no longer holding:

- **M2 no longer holds.** `board-answer.ts:69` calls `ticketLaneData(opts)` once and hands `ticketData` to `discoveryLanes` (`board-answer.ts:112`); `discovery-lanes.ts` does not call it again. The twice-per-poll `referencedIssues` scan is gone.

Out of scope, and stated so the finding is not lost:

- **M4 stays with the archived-toggle work.** `board-answer.ts:122` still feeds every cached open and closed ticket to the topic set. #1700 itself assigns the visible-groups rule to the toggle slice, and #1829 lists that work under #1684.
- **L2 stays open.** `ticket-lanes.ts:136` sets the lane row `id` to `row.number`, which is the key the topic set stores in `ticketKeys`. No test ties the two. The test in the L3 slice below covers it as a side effect, and the plan does not claim L2.

## Design

### Approach

- **`[decision-domain-rule]` The topic set is a rule in `@plot-pm/domain`.** A new `packages/domain/src/rules/topic-set.ts` exports `topicSet(stories, tickets, maxTopics)` and the types `TopicStory`, `TopicTicket` and `TopicEntry`. Every function is an arrow function, as the domain package requires. The stop-word, modifier and noise sets move as module constants. The domain exports it from `index.ts`. The rule imports nothing.
- **`[decision-behaviour-kept]` The extraction keeps today's behaviour.** The slice moves the code and changes no stop word, no ranking and no cut-off, so the existing tests move to the domain unchanged and the corpus of topics the board shows does not move, except through the objective change below. TSDoc is factual: what each export does, takes, returns.
- **`[decision-full-objective]` The topic text reads the whole objective.** `parseStoryRecord` keeps `objective` at its 200-character cut for the card and also returns the untruncated section as `objectiveText`. `storyTopicInput` becomes a domain function over the story card facts and joins `objectiveText` and `design`. The card payload and its schema do not change.
- **`[decision-built-once]` The board builds the topic set once per answer.** `boardAnswer` asks `ticketLaneData` first, then passes the open and closed ticket rows into the `boardState` query, and `boardState` calls `topicSet` once with stories and tickets. The second call in `board-answer.ts` and its comment are removed. Where `ticketLaneData` answers `null`, `boardState` receives no tickets and builds the set from stories alone, which is what the answer holds today.
- **`[decision-wiring-test]` A board test holds the wiring.** It builds a board answer over a fixture with an issue cache and asserts that the topic set names ticket keys, that each key equals a ticket lane row `id`, and that `topicSet` runs once. A second case removes the issue cache and asserts the stories-only set.

### Open Questions

- [ ] `[question-ask-board]` `plot-ask.mjs board` (`entry/ask.ts:134`) calls `boardState` with no ticket rows and so keeps a stories-only topic set. Recommendation: keep it, because that caller reads no tag cloud; the slice states this in the TSDoc of the new query field.
- [ ] `[question-objective-field]` `objectiveText` adds a second objective string to the story record that every `parseStoryRecord` caller receives. Recommendation: accept it, because the record is an in-process value and not on the wire; the alternative is a second parse of the file for topics, which spends a read.
- [ ] `[question-topics-in-board-state]` Should `boardState` stop computing topics and `boardAnswer` own them? That removes the call from `boardState` and makes the stories-only fallback `boardAnswer`'s job. Recommendation: no, so `boardState` stays complete for its other caller.

## Slices

### The topic set is a domain rule built once

- `feature/the-topic-set-is-a-domain-rule` — `topicSet` and its helpers move into `@plot-pm/domain` as arrow functions with unit tests; the topic text reads the whole objective; `boardAnswer` and `boardState` build the set once <!-- builds: packages/domain/src/rules/topic-set.ts with topicSet and the topic story input, objectiveText in story-record.ts, the query field and the single call in board.ts and board-answer.ts, removal of packages/board/src/server/topics.ts and of storyTopicInput from board.ts --> <!-- tests: tests that fail before the change. packages/domain/test/topic-set.test.ts: the cases of the-topics-name-their-tickets.test.ts against topicSet (fails before: the module is missing); a story with an objective of 300 characters whose term sits after character 200 yields a topic (fails before: the card cut drops it); a topic in every story and every ticket is excluded; maxTopics bounds the result; an empty input yields an empty list. packages/domain/test/story-record.test.ts: objectiveText holds the whole section while objective stays at 200 characters. packages/board/test/unit/the-topics-name-their-tickets.test.ts: a board answer with an issue cache names ticketKeys equal to the ticket lane row ids, the topic set is built once per answer, and an answer with no issue cache falls back to stories alone --> → #4185

## Notes

Created on 2026-12-11 from issue #1829, member #1700 (findings M1, M3, L1, L3), at the Should tier. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The move, the objective change and the single call share one test file and one payload, and splitting them leaves a second build of the set in between.

The `ticketKeys` check in the wiring test covers the join that L2 describes without closing L2.

**Docs to update:** the TSDoc of `topicSet` and `parseStoryRecord`; the comments in `board.ts` and `board-answer.ts` that describe the stories-only first build and the second build.

**Proposed MoSCoW tier:** Should.
