# Operator juror

Position: amend

Lens: what a person who runs the fleet and the board sees on a plan card before and after the change, whether a failure can read as a fact, and how the change rolls back.

## (a) Defect statement

True on `origin/main` (`f2cf27e5f`). `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:362-371`) takes the `Assignee:` names, else the newest `Started:` record, else nobody, and `assignedFrom` has only `assigned` and `started`. `planOwner` (`rules/plan-owner.ts`) reaches the approver and the author behind `declaresSpelling`. `board.ts:3358-3359` puts `card.author` on the card and `planFactsOf` (`server/plan-facts.ts:105`) drops it. The four motivating PRs exist and are open, all by `eins78`: #3994 `idea/docs-site`, #3939 `idea/the-board-installs-as-an-app`, #3935 `idea/plot-runs-as-typescript-on-node-26`, #3943 `feature/the-board-serves-under-a-path`. All four are branch-only, so their author comes from the branch path (`board.ts:1425` and `:2971-2973`), not from `refs.planAuthors` on `origin/main`. The plan's Motivation cites only the default-branch walk; `[question-branch-only-evidence]` and `[question-citation-drift]` already name this, and both are still open.

## (b) Approach

The fix works for the four motivating plans. Two operator-visible effects are not decided and one failure mode is not addressed.

1. **A failed author read now changes the chip and reads as a fact.** `board.ts:2769-2775` turns a failed `refs.planAuthors` (`read.ok === false`) into an empty map, and `card.author` is then absent. Today that failure touches no chip. After the change, the same failure turns every card that the fallback had named back into the dashed circle with the word `unassigned` (`card-presentation.ts:587`, `Card.tsx:417`). The operator sees "nobody owns these plans", which is a statement about the plans, while the true cause is a git read that failed. The board already has the honest form: `assignees: { unknown: ... }` presents as `Assignee unknown`. The plan must state what a failed author read shows on a card with no `Assignee:` and no `Started:`, and the slice must test it. Recommendation: the board passes `author` as a known/unknown reading, and a failed read on a card that would fall back yields `Assignee unknown`, not `Unassigned`. An absent entry for a still-local plan stays `''`.

2. **The `unassigned` cue disappears from almost every card.** Round 1 measured 1051 of 1063 plan files added under the identity `Jan Wloka`, which agents also commit under, and `People` declares that spelling. So after the change nearly every plan with no written assignment shows a filled `JW` avatar instead of a dashed circle with `unassigned`. Only the tooltip says `Authored by`; the avatar, the accessible name and the missing word read the same as `Assigned: @jwloka` (`Card.tsx:405-425`). An operator who scans the Planning tab for work nobody has taken up loses that signal, and a plan an agent wrote reads as one the operator took. `[question-chip-misread]` and `[question-agent-identity]` raise this and leave it open. The plan must decide it before approval: either the presentation marks a derived name visibly (for example the word `author` beside the avatar, the slot `word` already exists, or an outlined avatar), with a test that `authored` and `assigned` present differently in `label` or `word`; or the plan states that the cue is lost and why that is acceptable.

3. **Terminal plans.** `[question-terminal-plans]`: 71 Released, Rejected and Superseded plans gain an author chip. That is noise rather than harm, but the plan must pick one answer and test it, as the question itself says.

Rollback is clean: the change is read-side only, writes no file, record or index, and a revert of the one slice restores today's chip. The plan can say so in one line.

## (c) Slices and tests

One slice is right for the size. The test list is not fails-first as written: the undeclared, empty, Assignee-wins, Started-wins, approver-alone, mine-filter and `planOwner` cases pass on `main` today (`[question-test-claims]`). Only the declared-author case, the `planFactsOf` pass-through and the `authored` presentation fail before the change. `presentAssignees` is not exported (`card-presentation.ts:579`), so its test goes through `presentCard`. Missing tests from this lens: a failed author read on a fallback card; a branch-only card (the path the four motivating plans take); and, depending on decision (b)2, a test that `authored` and `assigned` present differently in more than the tooltip. `[question-exhaustive-match]` is correct that a missing `authored` arm compiles and shows `@handle` with a bare tooltip, so the presentation test is the only guard and must be named as such.

## (d) Amendments before approval

1. State and test what a failed `refs.planAuthors` or branch author read shows on a card with no `Assignee:` and no `Started:`; it must not read `Unassigned`. Recommended: `Assignee unknown`.
2. Decide `[question-chip-misread]` and `[question-agent-identity]` in the Approach: either a visible marker for `authored` beyond the tooltip, with a test, or a stated acceptance that the `unassigned` cue disappears for agent-written plans.
3. Decide `[question-terminal-plans]` and add its test.
4. Add a branch-only test (`[question-branch-only-evidence]`), since all four motivating plans take that path.
5. Split the slice's test list into "fails before" (declared author, `planFactsOf` pass-through, `authored` presentation via `presentCard`, failed-read case) and "regression guards" (the rest), and drop the claim that all fail first.
6. Fix the two drifted citations (`ports/refs.ts:781`, `plan-facts.ts:105`), add `docs/domain/card-grammar.md:43` to Docs to update, and say in Motivation that the four plans are branch-only.
7. Close or answer every remaining Open Question box; thirteen unchecked boxes leave the implementer to decide operator-visible behaviour.

## What I read and ran

Read: the plan in the worktree; `packages/domain/src/rules/plan-card-facts.ts` (TSDoc and body, 340-425); `packages/domain/src/rules/plan-owner.ts`; `packages/domain/src/entities/person.ts` (`resolvePerson`, `declaresSpelling`); `packages/board/src/app/lib/card-presentation.ts:139-145, 579-596`; `packages/board/src/app/components/Card.tsx:400-430`; `packages/board/src/server/plan-facts.ts:95-120`; `packages/board/src/server/board.ts:2755-2800, 2960-2980, 3350-3365`; `packages/domain/src/ports/refs.ts:781-812`; `packages/domain/src/adapters/refs/refs-git.ts:1165-1192`; `packages/domain/src/rules/ownership.ts:330-355`; `packages/domain/src/rules/section-summary.ts:170-200`.

Ran:
- `git rev-parse --short origin/main` (f2cf27e5f)
- `grep -rn "assignedFrom" packages/domain/src packages/board/src`
- `grep -rn "assignees" packages/domain/src packages/board/src/app packages/board/src/server packages/fleet/src`
- `grep -rn "'unassigned'\|Unassigned" packages/board/src packages/domain/src`
- `grep -rn "planAuthors\|card.author" packages/board/src/server/board.ts`
- `grep -n "branchPlanAuthors" packages/board/src/server/*.ts`
- `gh pr view <n> --json headRefName,state,author` for 3994, 3939, 3935, 3943
