# Shape and slices — a-plan-card-names-its-declared-author

Position: proceed
Shape: I

The plan adds one fallback step to an existing rule, one schema literal and one tooltip sentence. No layer holds real complexity, and the data it needs already reaches the board (`packages/board/src/server/board.ts:3358-3359` sets `card.author`). One slice is the expected count for an I plan.

## Findings

1. **Feature Overlap.** The plan has no `### Kept behaviour` heading; the Changelog's second and third bullets state the kept behaviour instead (undeclared author shows nobody, approver never an assignee, `Assignee:` and `Started:` win). Each has a named test in the slice. Checked against the code:
   - `planCardFacts` today ends at `Started:` (`packages/domain/src/rules/plan-card-facts.ts:364-371`); the new step sits after both, so the assigned and started paths keep their answers.
   - `assignedFrom` has one reader outside the rule: `presentAssignees` (`packages/board/src/app/lib/card-presentation.ts:578-592`, called at `:735`). `ownership.assignees` has the same single reader. No filter or count reads them, so the change in `assignees` for authored plans reaches only the chip.
   - The mine filter reads the raw `row.author`, not card facts (`packages/domain/src/rules/ownership.ts:344`), so its answer cannot change; the planned test confirms a fact that holds by construction.
   - `planOwner` (`packages/domain/src/rules/plan-owner.ts`) gets the shared `declaredPerson` helper. Its approver/author step maps one-to-one onto a helper that returns `''` when undeclared. Its assignee step keeps the raw spelling where undeclared, so it cannot use `declaredPerson` without a behaviour change. The slice's "planOwner answers as before" test must include an undeclared `Assignee:`. Risk is low; I record it, and it is not a defect.
   - Story and ticket cards write `assigned` only (`story-card-facts.ts:171`, `ticket-card-facts.ts:133`); a new literal does not change them.
2. **Behaviour-slicing symmetry.** The plan names failures for the new input: an undeclared author, an empty author, an approver alone. Each maps to an output: no assignee and `null`. An unread author (no entry in `planAuthors`) becomes `''` through `card.author ?? ''` and takes the empty-author output. None missing.
3. **Scattered Slices.** `[question-branch-only]` asks the slice to "confirm that a branch-only card shows the same chip", but the slice's `tests:` list has no branch-only case. The branch-only author comes from the same `planAuthors` map and passes through the same `planFactsOf`, so the risk is small. Add one line to the tests or close the question as answered by construction. No other scenario lacks a slice.
4. **Feature Gap.** None. Every scenario starts from existing elements: `planCardFacts`, `assignedFrom`, `card.author`, `presentAssignees`, `People`.
5. **Obfuscated Slices.** None; one slice.
6. **Groundwork first.** Not applicable (Shape I, not V).
7. **Tracer first.** Not applicable (Shape I, not A).

## Factual note, not a shape defect

The Notes say "the schema change breaks the presentation's exhaustive match until it follows". `presentAssignees` has no exhaustive match. It is a ternary chain over `from?.source` that falls through to the bare label (`card-presentation.ts:589-590`). Without the presentation change, an authored card shows `@handle` as its tooltip, and nothing breaks. The single-branch decision still holds, because the change is small. The stated reason is wrong and should be corrected.

---
I did not read the original plan file, its git history, the idea branch or `.plot/panels/` (apart from writing this file). I read only the blind copy and the code under `packages/` and `skills/feature-shapes/SKILL.md`.
