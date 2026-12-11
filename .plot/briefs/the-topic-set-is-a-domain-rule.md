## Implementation brief — the-topic-set-is-a-domain-rule

- **Plan (canonical):** docs/plans/2026-12-11-the-topic-set-is-a-domain-rule.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4169 merged
- **Branch:** `feature/the-topic-set-is-a-domain-rule` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (`Review: pr`, Auto-review on)

One slice, no slice above or below it, no `waits:` line.

### What to build

The Discovery tag cloud's topic set is computed by `extractTopics` in `packages/board/src/server/topics.ts`, written as `function` declarations, and the board builds it twice per `/api/board` answer: `boardState` at `board.ts:3665` builds it from stories alone, then `controllers/board-answer.ts:120` builds it again with tickets and replaces the first result. The topic text of a story carries only 200 characters of the objective, because `parseStoryRecord` (`packages/domain/src/rules/story-record.ts:105`) truncates `objective` for the card, while `design` arrives whole. Nothing tests the wiring in `board-answer.ts`.

Move the rule into `@plot-pm/domain`:

- New `packages/domain/src/rules/topic-set.ts` exports `topicSet(stories, tickets, maxTopics)` and the types `TopicStory`, `TopicTicket`, `TopicEntry`. Arrow functions only (`export const f = (…) => …`). Stop-word, modifier and noise sets become module constants. It imports nothing. Export it from the domain `index.ts`.
- `parseStoryRecord` keeps `objective` at its 200-character cut and also returns the untruncated section as `objectiveText`. `storyTopicInput` leaves `board.ts` and becomes a domain function over the story card facts that joins `objectiveText` and `design`. The card payload and its schema do not change.
- `boardAnswer` asks `ticketLaneData` first and passes the open and closed ticket rows into the `boardState` query; `boardState` calls `topicSet` once with stories and tickets. Remove the second call in `board-answer.ts` and the comments that describe the stories-only first build and the second build. `ticketLaneData` answering `null` means `boardState` gets no tickets and builds from stories alone, as the answer holds today.
- Delete `packages/board/src/server/topics.ts`.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Behaviour is kept.** The slice moves code and changes no stop word, ranking or cut-off. The existing cases move to the domain unchanged. The only intended change in output is the objective text, where a story whose objective runs past 200 characters can add topics from its later text. Do not tune extraction in this change.
- **`boardState` keeps computing topics.** The alternative (`boardAnswer` owns topics, `boardState` drops them) was rejected so `boardState` stays complete for its other caller, `plot-ask.mjs board` (`entry/ask.ts:134`), which passes no ticket rows and keeps a stories-only set. State that in the TSDoc of the new query field.
- **`objectiveText` on the story record is accepted.** The record is an in-process value, not on the wire. The alternative, a second parse of the file for topics, spends a read.
- **Out of scope, do not fold in:** M4 (`board-answer.ts:122` feeds every cached open and closed ticket to the topic set; the archived-toggle work under #1684 owns it) and L2 (`ticket-lanes.ts:136` sets the lane row `id` to `row.number`; the wiring test covers the join as a side effect, and the plan does not claim L2). M2 no longer holds.
- **Invariant carried over:** an absent issue cache is not an empty one. With no cache the answer falls back to stories alone; it never reads as "no tickets match".
- **TSDoc is factual:** what each export does, takes, returns, how it fails. No decision history in comments (CLAUDE.md, The Domain Package). The terminology follows the specs: say Slice, not Wave, in new code.

### Done when

The plan's tests list is the specification. The assertions that a naive implementation would pass without:

- `packages/domain/test/topic-set.test.ts`: the cases of `the-topics-name-their-tickets.test.ts` against `topicSet` (fails before: module missing); a story with a 300-character objective whose term sits after character 200 yields a topic (fails before: the card cut drops it); a topic in every story and every ticket is excluded; `maxTopics` bounds the result; empty input yields an empty list.
- `packages/domain/test/story-record.test.ts`: `objectiveText` holds the whole section while `objective` stays at 200 characters.
- `packages/board/test/unit/the-topics-name-their-tickets.test.ts`: a board answer with an issue cache names `ticketKeys` that equal ticket lane row `id`s (catches a key drift between topic set and lanes); `topicSet` runs once per answer (catches a leftover second call); an answer with no issue cache falls back to stories alone.

Plus: the board bundle is generated output, so commit no bundle diff (`scripts/check-no-bundle-diff.sh`); add a changeset (package `@plot-pm/board`, description first, `bumps:` block last); run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

No `.sh` file is in scope, so `scripts/check-shell-lines.sh` should not move; if the change touches one, pay for any growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/topic-set.ts`, `packages/domain/src/rules/story-record.ts`, the domain `index.ts` export, `packages/board/src/server/board.ts` (topic call and `storyTopicInput` only), `packages/board/src/server/controllers/board-answer.ts`, removal of `packages/board/src/server/topics.ts`, and the tests named above. No other `feature/*` branch is on origin at dispatch (`git ls-remote` returned 0), so no collision is known.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
