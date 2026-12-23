# Panel moderation: a-plan-card-names-its-declared-author

Subject: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md` at `origin/idea/a-plan-card-names-its-declared-author` (`9587cff56`), compared with `origin/main` at `f2cf27e5f`. Commitment: `Position: proceed|amend|reject`. Every verdict passed `plot-panel.mjs check` on the first attempt; no juror was sent back.

## Reconcile answer

```
unanimous	amend	correctness,operator,factory-fit
```

## Jurors

| Lens | Position | Evidence |
|------|----------|----------|
| correctness | amend | Read the cited code on `origin/main` and ran `git grep` over every reader of `assignedFrom` and `planCardFacts(`. Tried the domain unit tests; `vitest` is not installed in the main checkout, so the fails-first claims rest on reading. |
| operator | amend | Read the rule, presentation and `Card.tsx` render path, ran greps over `assignees` and `Unassigned`, and ran `gh pr view` on the four motivating PRs (all open, all branch-only, all by `eins78`). Ran no tests. |
| factory-fit | amend | Read the code and the refs fixture, ran `gh pr list` and a diff loop over every open branch on origin against the five source files: no collision. Ran no tests. |

## Agreement

All three jurors confirm the defect on `origin/main`: `board.ts:3358-3359` sets `card.author`, and `planFactsOf` (`plan-facts.ts:105`) drops it before `planCardFacts` runs. All three find the mechanism sound, inside the layering rule, with no new git call, and the one-branch slice correctly sized. All three find the `<!-- tests: -->` comment mislabels regression guards as fails-first, the Notes' "exhaustive match" reason false, the branch-only path untested although all four motivating plans take it, `docs/domain/card-grammar.md:43` missing from the docs list, and two citations drifted.

## Named disagreements

The jurors share a position and differ on what they treat as blocking:

1. **The failed author read.** The operator juror names it as the first operator-visible defect: `board.ts:2769-2775` turns a failed `refs.planAuthors` into an empty map, so after the change every fallback card reads `Unassigned` where the truth is that the read failed. It recommends `Assignee unknown`. The factory-fit juror adopts the point as a decision an agent cannot make alone. The correctness juror does not raise it. The disagreement is whether a read failure belongs to this plan's scope; two of three say it does.
2. **The chip marker.** The operator juror wants a visible marker for `authored` beyond the tooltip (the slot `word` exists), or an explicit acceptance that the `unassigned` cue disappears from almost every card. The correctness juror treats `[question-agent-identity]` as a Changelog decision, not a presentation one. The factory-fit juror asks only that the expected `PresentedAssignees` object be written into the test line, whichever way it is decided.
3. **The reading name.** Only the correctness juror finds that a new top-level `author` reading sits beside `shapeGate.reading.author` (`plan-card-facts.ts:263`), which holds the Shape letter. The other two did not read that far.
4. **`declaredPerson` scope.** Correctness and factory-fit both say the helper can replace only `planOwner`'s approver-and-author step; factory-fit names the concrete regression (`plan-owner.test.ts:24`, an undeclared Assignee kept as written). The operator juror does not address it.

## Shared blind spot check

- **No juror ran a test.** All three verdicts on fails-first come from reading code. The claim that only three or four cases fail first is plausible but unexecuted.
- **All three anchored on the round-1 Open Questions.** Each verdict largely re-ranks the thirteen existing questions. None asked whether the fallback is the right fix at all, against the alternative of writing `Assignee:` on the four plans or teaching `/plot-idea` to write it at creation; a derived owner shown for 71 terminal plans and for every agent-written plan is a large visible change for a defect measured on four cards.
- **None checked the board's other renderings of the chip** (agent rows, delivery rows, mobile width) beyond `Card.tsx`; `presentAssignees` is the one reader, but the visual consequence at 375 px was not looked at.

## Amendments the plan needs

1. Answer every Open Question in the Approach and check it off; at minimum decide `[question-terminal-plans]`, `[question-chip-misread]`, `[question-agent-identity]` and `[question-third-owner-rule]`, and record `[question-mine-filter]` as answered "no change" (the filter reads `card.author` through `ownership.ts:344` and `mine-filter.ts:145-148`, not the facts).
2. State what a failed `planAuthors` or branch author read shows on a card with no `Assignee:` and no `Started:` (recommended: `Assignee unknown`, not `Unassigned`), and add its test.
3. Narrow `[decision-shared-helper]`: `declaredPerson` replaces only `planOwner`'s approver-and-author step, the Assignee keeps its as-written answer, and `ownerOf` (`delivery-row-facts.ts:68-75`) stays out with a stated reason.
4. Rename the new reading (for example `gitAuthor`) or state why `author` does not collide with `shapeGate.reading.author`.
5. Split the slice's `tests:` comment into "fail before" (declared-author fallback, `planFactsOf` carries the author, `Authored by @<handle>` through `presentCard`, `declaredPerson` exists, a branch-only board-build card shows the chip) and "regression guards" (undeclared, empty, Assignee-wins, Started-wins, `planOwner` unchanged); drop or relocate the approver-alone case, which tests nothing in `planCardFacts`.
6. Replace the Notes' "exhaustive match" reason with the true one, and name the `presentAssignees` test as the only guard for the `authored` arm.
7. Add `docs/domain/card-grammar.md:43` to "Docs to update", fix the citations to `ports/refs.ts:781` and `plan-facts.ts:105`, and say in Motivation that the four plans are branch-only (`board.ts:2971-2973`).
8. State in one line that the change is read-side only and a revert of the slice restores today's chip.
