# Contradiction lens: a-plan-card-names-its-declared-author

Position: amend

Lens: does the plan disagree with a sibling plan, or with a decision, test, TSDoc or doc already in this repo? Read on the worktree at `c071381c4`. Siblings read: 5 of 5. None of them touches `assignedFrom`, `assignees`, `planCardFacts`, `planOwner` or the card presentation. Their only `Assignee` hits are their own Status lines, so I found no conflict with a sibling plan.

## 1. Contradictions with earlier repo decisions

**F1 — `docs/domain/card-grammar.md:43` states the opposite, and the plan does not name it for update. Severity: misleads.**
Plan line 64: "**Docs to update:** the TSDoc of `planCardFacts`, `planOwner` and the `assignedFrom` schema field."
`docs/domain/card-grammar.md:43` reads: "`ownership.assignees` is the list of handles resolved through `People`: a ticket's tracker assignees, a story's `author:`, a plan's `Assignee:`. The approver is not an assignee." After the slice, a plan's assignee can also come from its git author. The doc already omits the `Started:` source, so it is stale today, and this plan makes it more wrong. The plan must add `docs/domain/card-grammar.md` to "Docs to update", and the update should name both derived sources.

**F2 — A third "whose plan" rule exists, and the plan says there are two. Severity: misleads.**
Plan line 27: "Two rules answer *whose plan is this* and disagree on those plans." Plan line 44 (`[decision-shared-helper]`): "`planOwner` and `planCardFacts` both call it, so the two rules cannot disagree on what counts as declared."
`packages/board/src/app/lib/agent-rows/delivery-row-facts.ts:68-75` holds `ownerOf`: "The person a plan or row names, as written: the assignee, else the approver, else the author." It takes the approver and the author as written, with no `declaresSpelling` check. So the board holds a third answer, with a third declaration policy (none), and the shared helper does not reach it. The plan must name `ownerOf` and decide one of two things: it joins `declaredPerson`, or it stays out of scope with a stated reason. The plan must also drop the "cannot disagree" claim, or limit it to the two rules it names.

**F3 — The source word is asymmetric with story cards. Severity: cosmetic.**
Plan line 34: "Story and ticket cards write `assigned` only (`story-card-facts.ts:171`, ...)". `story-card-facts.ts:170-171` makes a story's `author:` an assignee with `{ source: 'assigned' }`, so its tooltip reads "Assigned: @x". A plan's author will read "Authored by @x" under `{ source: 'authored' }`. The two are defensible: a story's `author:` is a written front-matter field, and a plan's git author is derived. But the plan names the fact and does not state this reason. One sentence in `[decision-source-authored]` closes it.

## 2. Tests, TSDoc and docs that pin current behaviour

- `packages/domain/test/plan-card-facts.test.ts:107-115`: "an approved plan with no Assignee: and no Started: is unassigned, never its approver". The fixture passes no author, so this test stays green with an optional `author` reading. It does not contradict the plan. The test name stays true only while the author is absent, and the slice already adds an "approver alone yields none" case. No conflict.
- `plan-card-facts.ts:345-348` TSDoc ("where it names none, the person on its newest `Started:` record; the approver is never an assignee"): the plan names it for update. No conflict.
- `card-facts.ts:316-320` schema TSDoc ("the item's own assignment, or the newest `Started:` record"): the plan names it for update. No conflict.
- `plan-owner.ts:16-25` TSDoc: the plan names it. No conflict.
- `card-presentation.test.ts:74,89,100,521` and `plan-card-grammar.browser.test.ts:166` assert the `Assigned:` and `Started by` tooltips. Those fixtures carry no author, so they do not change.
- `docs/domain/card-grammar.md:43`: not named. See F1.

## 3. Internal consistency

**F4 — The Notes claim an exhaustive match that does not exist. Severity: cosmetic.**
Plan line 62: "the schema change breaks the presentation's exhaustive match until it follows." `presentAssignees` (`card-presentation.ts:592-593`) is a ternary chain with a bare `label` fallback: `from?.source === 'started' ? … : from?.source === 'assigned' ? … : label`. A new `authored` literal compiles and renders "@handle" with no "Authored by". Nothing breaks, so neither the type checker nor CI forces the presentation step. That is a reason to keep it in the one slice, and the slice's test (`presentAssignees` over `authored` reads `Authored by @<handle>`) does pin it. Only the stated reason is wrong, so the line should be corrected.

I found no other contradiction among the Changelog, the Design, the Slices and the Open Questions. The ranking below `Started:` (`[question-order]`) matches Changelog line 19 and `[decision-author-fallback]`. The tooltip text matches between Changelog line 17 and `[decision-source-authored]`. The approver exclusion matches between Changelog line 18 and `[decision-approver-never]`.

## 4. Other readers of `assignedFrom` and `assignees`

- `facts.ownership.assignedFrom`: the only production reader is `presentAssignees` (`card-presentation.ts:580,735`). The other hits are the writers (`story-card-facts.ts`, `ticket-card-facts.ts`) and tests. No silent change.
- `facts.ownership.assignees` for plans: the only production reader is `presentAssignees`. The *mine* filter reads the raw card fields, not the facts. `mine-filter.ts:170` builds `{ kind: 'plan', assignee: card.assignee, author: card.author, approver: card.approver }` for `ownership.ts:344`, which already counts the author, so the slice leaves *mine* unchanged. That matches the plan's `[question-mine-filter]` recommendation.
- The unassigned counts (`waiting-tickets.ts:173-174`, `TicketsSection`, `section-summary.ts:176`) read ticket rows, not plan facts. No change.
- `two-plans-sharing-a-slug-keep-their-own-facts.test.ts:53` asserts `assignedFrom` over a built board. Both plans carry `Started:`, which outranks the author, so the expectation holds.
- I found no sorting or sprint view keyed on plan `facts.ownership.assignees`.

## Summary

No finding blocks. Amend the plan in three places before approval: add `docs/domain/card-grammar.md:43` to the docs to update (F1); name the board's `ownerOf` in `delivery-row-facts.ts:68-75` and either include it in the shared helper or scope it out (F2); correct the "exhaustive match" claim in Notes (F4). F3 needs one sentence.
