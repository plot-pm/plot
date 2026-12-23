# Correctness juror: a-plan-card-names-its-declared-author

Position: amend

Lens: correctness. Subject: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md` at `origin/idea/a-plan-card-names-its-declared-author`, compared with `origin/main` at `f2cf27e5f`.

## (a) Is the defect stated truly?

Yes. Each mechanism the Motivation names holds on `origin/main`:

- `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:364-371`) takes the `Assignee:` names, else `newestStart(records.startedRaw)`, else nobody. `assignedFrom` is `assigned`, `started` or `null`. The schema at `packages/domain/src/entities/card-facts.ts:321-323` holds exactly the two literals.
- `planOwner` (`packages/domain/src/rules/plan-owner.ts`) takes the Assignee, the sprint Owner, then the first of approver and author whose spelling `declaresSpelling` declares.
- `board.ts:3358-3359` sets `card.author` from `planAuthors` before `board.ts:3519` calls `planFactsOf`, so the author is on the card when the facts are built. `planFactsOf` (`plan-facts.ts:105-112`) passes `assignee` and never `author`. The author therefore reaches the card and is dropped at the domain call.
- `refs.planAuthors` runs one `git log --diff-filter=AR --format=@%H\t%an` walk (`refs-git.ts:1171-1177`), and `authorsOf` follows renames back to the first adding commit, so the author is the plan's first author and not a renamer. The value is the git author NAME (`%an`), which `People` declares as a spelling (`eins78 = Max Albrecht`, `jwloka = Jan Wloka`), so `declaresSpelling` matches it.
- Branch-only plans take their author from the branch's adding commit on both build paths (`board.ts:2665` into `branchAuthors`, merged at `:2769-2775`; and `:2971-2973` on the served path). The four motivating plans are branch-only, so this path is the one that carries the fix for them.

Two citations drifted, as `[question-citation-drift]` already says: `ports/refs.ts:781` (not `:767`) and `plan-facts.ts:105` (not `:100`).

## (b) Does the Approach fix it without a new defect?

The mechanism fixes the stated defect and adds no git call. I found no regression in other consumers:

- Only `presentAssignees` (`card-presentation.ts:579-593`, called at `:735`) reads `facts.ownership.assignees` or `assignedFrom`. No placement, section, filter or fleet rule reads them. The blast radius is the chip and its tooltip.
- The mine filter reads the card's raw `assignee`, `author` and `approver` through `ownership()` (`packages/domain/src/rules/ownership.ts:344`), not the facts. An authored card already counts as mine today, so `[question-mine-filter]`'s answer is "no change" by construction; the proposed mine-filter test is a regression guard and cannot fail before.
- Layering holds: the fallback is a domain rule over a value reading; the board passes a field it already holds; the sentence lives in the board's presentation module, as `started` does. `declaredPerson` in `plan-owner.ts` imported by `plan-card-facts.ts` stays inside the domain. Both must be arrows.

Defects in the plan's text, not its mechanism:

1. **The Notes give a false reason for one branch.** "The schema change breaks the presentation's exhaustive match until it follows" is untrue: `presentAssignees` is a ternary chain ending in a bare `label` fallback (`card-presentation.ts:589-590`), so a schema with `authored` and no presentation arm compiles and shows `@handle` with no prefix. One branch is still right (a domain literal and its one sentence belong together), but the plan must say that reason, and must say that the `presentAssignees` test is the only guard.
2. **`declaredPerson` cannot serve `planOwner`'s Assignee step.** `planOwner` shows an undeclared Assignee as written, and `declaredPerson` returns `''` for an undeclared spelling. The helper therefore replaces only the approver-and-author step. `[decision-shared-helper]` says "the two rules cannot disagree on what counts as declared"; that holds for the declared test only, and a third rule, `ownerOf` (`delivery-row-facts.ts:68-75`), applies no declared test at all. The decision must name its actual scope and state that `ownerOf` stays out.
3. **The reading name collides with an existing word.** `PlanCardFactsReadings` already carries `shapeGate.reading.author`, the Shape letter (`plan-card-facts.ts:263`). A top-level `author` holding a git name next to a nested `author` holding `V`/`O`/`H` invites a wrong read. Name the new reading `gitAuthor` or `addedBy`, or say why `author` stays.
4. **The terminal-plan and agent-identity effects are undecided.** 71 terminal plans gain a chip, and 1051 of 1063 plan files carry `Jan Wloka`, the identity agents also commit under. Neither is a code defect, but each is a behaviour the slice ships, and the plan leaves both as open questions with no recommendation. A plan must decide what it ships: either apply the fallback to every phase and say so in the Changelog, or restrict it (for example to non-terminal states) and test that restriction.

## (c) Are the slices and tests sufficient and fails-first?

The slice is one branch, which suits a change of this size. The test list is not accurate as written:

- The `<!-- tests: tests that fail before the change ... -->` header covers every listed case, but only three can fail before the change: the declared-author case in `plan-card-facts.test.ts` (fails: assignees empty), the `planFactsOf` author case (fails: the author is dropped), and the `presentAssignees` `authored` case (fails: the detail reads the bare label). `declaredPerson` fails only because it does not exist yet. The undeclared, empty, Assignee-wins, Started-wins, approver-alone, mine-filter and `planOwner`-unchanged cases pass before and after; they are regression guards and must be labelled so.
- "An approver alone yields none" tests nothing in `planCardFacts`: the readings carry no approver. Either drop it, or move it to `planFactsOf` over a card with `approver` set and no `author`, where it guards the board's pass-through.
- `presentAssignees` is not exported; its existing test reaches it through the exported presentation call (`card-presentation.test.ts:100` asserts `detail: 'Started by @jwloka on 2026-11-06'`). The plan must say the new case goes the same way.
- No listed test covers the branch-only path that the four motivating plans take. Add one over the board build (`collectPlans` or the served path) that gives a branch-only plan with a declared author and asserts the chip, or state why the `planFactsOf` test covers it (it does not: that test starts after `card.author` is set).
- The existing test `plan-and-story-cards-carry-owner.test.ts` ("a plan card with no type and no assignee says so") builds a card with no `author`, so it keeps passing; name it as the unchanged guard for the empty case rather than adding a duplicate.

I could not run the domain tests: `vitest` is not installed in the main checkout (`ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`). The fails-first reasoning above is from reading the code paths.

## (d) Amendments before approval

1. Replace the Notes' "breaks the presentation's exhaustive match" with the true reason for one branch, and name the `presentAssignees` test as the only guard for the `authored` arm.
2. Narrow `[decision-shared-helper]`: the helper replaces `planOwner`'s approver-and-author step only, and `ownerOf` in `delivery-row-facts.ts` stays out, with the reason.
3. Rename the new reading (for example `gitAuthor`) or state why `author` does not collide with `shapeGate.reading.author`.
4. Decide `[question-terminal-plans]` and `[question-agent-identity]`, write the decision into the Changelog, and add a test for whichever phase rule is chosen.
5. Split the slice's test comment into "fail before" (declared author, `planFactsOf` author, `presentAssignees` `authored`, `declaredPerson` exists) and "regression guards" (the rest). Drop or relocate the approver-alone case.
6. Add a branch-only build test that carries a declared author to the chip.
7. Add `docs/domain/card-grammar.md:43` to "Docs to update"; it already omits the `Started:` fallback and would then omit two sources.
8. Fix the two drifted citations (`ports/refs.ts:781`, `plan-facts.ts:105`).

## What I read and ran

Read: the plan at the worktree; on `origin/main` `packages/domain/src/rules/plan-card-facts.ts` (87-97, 263, 300-424), `packages/domain/src/entities/card-facts.ts:321-326`, `packages/domain/src/rules/plan-owner.ts`, `packages/domain/src/entities/person.ts:1-80`, `packages/domain/src/adapters/refs/refs-git.ts:200-245, 1165-1185`, `packages/board/src/server/plan-facts.ts:1-140`, `packages/board/src/server/board.ts` (2625-2670, 2760-2800, 2960-2980, 3350-3362, 3519), `packages/board/src/app/lib/card-presentation.ts:570-600`, `packages/domain/src/rules/ownership.ts:325-360`, `packages/board/src/app/components/Card.tsx:400-430`, `packages/board/test/unit/plan-and-story-cards-carry-owner.test.ts`, `docs/domain/card-grammar.md:40-46`.

Ran:

- `git fetch -q origin; git rev-parse --short origin/main`
- `git show origin/main:<path> | grep -n / sed -n` over the files above
- `git grep -n "assignedFrom" origin/main -- packages` and `git grep -n "ownership\.assignees\|\.assignees\b" origin/main -- packages/board/src packages/domain/src packages/fleet/src`
- `git grep -n "planCardFacts(" origin/main -- packages` (one production caller: `plan-facts.ts:107`)
- `git grep -ln "planFactsOf" origin/main -- packages/board/test test`
- `git ls-tree -r --name-only origin/main | grep -E "plan-card-facts.*test|plan-owner.*test|plan-facts.*test|card-presentation.*test"`
- `pnpm --filter @plot-pm/domain exec vitest run test/plan-card-facts.test.ts test/plan-owner.test.ts` (failed: `vitest` not installed in the main checkout)
