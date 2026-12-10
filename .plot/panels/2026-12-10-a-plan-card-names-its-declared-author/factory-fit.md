# Factory-fit juror

Position: amend

Lens: can an unattended fleet agent build this slice from the plan alone in one PR; is the slice sized and ordered right; do the open questions block; does the slice collide with other open work.

## (a) Defect statement

True on `origin/main` (`f2cf27e5f`). `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:362-371`) stops at `Assignee:` then the newest `Started:` record; `assignedFrom` holds only `assigned` and `started` (`entities/card-facts.ts:321-324`). `planOwner` (`rules/plan-owner.ts`) reaches the approver and the author behind `declaresSpelling`. `board.ts:3358-3359` sets `card.author`, and `planFactsOf` (`server/plan-facts.ts:105-140`) drops it while it already passes `extras.directory`, which `board.ts:3163` reads from `People` and `:3480` hands on. So the build has every input; only the rule and the wiring are missing.

Two citations are stale (already parked as `[question-citation-drift]`): `refs.planAuthors` is at `ports/refs.ts:781`, `planFactsOf` at `plan-facts.ts:105`. The Motivation also leans on the default-branch walk while all four evidence plans are branch-only (`board.ts:2971-2973`). The defect is real; the Motivation's mechanism paragraph needs those corrections so an agent reading it greps the right lines.

## (b) Approach

The mechanism is sound and adds no git call. I checked the reach of the visible change: `facts.ownership.assignees` and `assignedFrom` are read in exactly one board place, `card-presentation.ts:735`. The mine filter reads `card.author` through `ownedFromRow` (`agent-rows/mine-filter.ts:145-148`) and `planOwnership([assignee, author, approver])` (`domain/src/rules/ownership.ts:344`), not the facts, so the chip cannot change a mine-filter answer. `[question-mine-filter]` is answerable now from code: no. The board contract imports `CardFactsSchema` from the domain (`contract/schema.ts:26`), so the new literal needs no second schema edit. No `switch` over `assignedFrom.source` exists anywhere, which confirms the Notes' "exhaustive match" reason is false.

Two places where an agent can introduce a defect because the plan does not say:

1. **`declaredPerson` inside `planOwner`.** `planOwner`'s `handle()` returns an undeclared Assignee as written (`plan-owner.test.ts:24`, "keeps an undeclared Assignee as the plan wrote it"). `declaredPerson` returns `''` for an undeclared spelling. An agent that replaces `handle()` wholesale with `declaredPerson` blanks undeclared Assignees on Release rows. The existing test catches it, but the plan must say `declaredPerson` replaces only the approver/author step.
2. **A failed author read.** `board.ts:2769-2771` turns a failed `refs.planAuthors` into an empty map. After the change that failure flips every fallback card from `@handle` to `Unassigned`, a statement about the plans caused by a git read. The operator juror raised this; it is a decision the plan has not made, so an agent will either ignore it or invent an answer.

## (c) Slices and tests

**Size and order: right.** One branch, five source files (`card-facts.ts`, `plan-card-facts.ts`, `plan-owner.ts`, `plan-facts.ts`, `card-presentation.ts`) plus tests in files that already exist (`packages/domain/test/plan-card-facts.test.ts`, `plan-owner.test.ts`, `packages/board/test/unit/card-presentation.test.ts`). The `refsFixture` already supports `planAuthors` and `branchPlanAuthors` with a `failing` switch (`adapters/refs/refs-fixture.ts:181`, `:510`), so a board-build test of the branch-only path and of a failed read is buildable the way `two-plans-sharing-a-slug-keep-their-own-facts.test.ts` builds one. Splitting would only separate a schema literal from its single writer; one PR is the correct cut.

**What an unattended agent cannot do from the plan as it stands:**

- **Thirteen unchecked open questions.** At least four change what gets built and have no answer an agent may choose: `[question-terminal-plans]` (all phases or non-terminal only — "either answer needs a test"), `[question-chip-misread]` (does the label or `word` carry the source, which changes `presentAssignees`' output and its test), `[question-third-owner-rule]` (is `ownerOf` in `delivery-row-facts.ts:68-75` in the diff), and the failed-read case above. A fleet agent either guesses, which turns a design choice into an unreviewed diff, or writes `PLOT-BLOCKED` and stalls the slice. Neither is a factory outcome.
- **The test list mislabels guards as fails-first.** The slice comment says "tests that fail before the change", but the undeclared, empty, Assignee-wins, Started-wins, approver-alone, mine-filter and `planOwner`-as-before cases pass on `main` today. An agent working red-green will see six "failing" tests pass and must decide whether the plan or the code is wrong. Only three fail first: the declared-author fallback in `planCardFacts`, `planFactsOf` carrying `author`, and the `Authored by` tooltip (through `presentCard`, since `presentAssignees` is not exported).
- **The branch-only path has no named test**, although it carries all four evidence plans.
- **Docs list incomplete:** `docs/domain/card-grammar.md:43` states a plan's assignees come from `Assignee:`; the slice would make that doc false, and the gate-free docs line omits it.

**Collisions: none found.** `gh pr list --search "Plan:" --state open` lists eleven open plan PRs; none of the other ten plan files names `plan-card-facts`, `card-presentation`, `plan-owner`, `plan-facts.ts`, `card-facts.ts`, `assignedFrom` or `presentAssignees`. No `bug/`, `feature/`, `docs/`, `infra/` or `idea/` branch on origin changes any of those five source files against `origin/main`. No active plan on `main` names them.

## (d) Amendments before approval

1. **Answer every open question in the Approach and check it off**, so the slice carries no fork. Concretely: (i) `[question-order]`: below `Started:` (as recommended). (ii) `[question-mine-filter]`: no, because the filter reads `card.author`, not `facts.ownership` — cite `mine-filter.ts:145-148` and `ownership.ts:344`, and drop the mine-filter test or label it a guard. (iii) `[question-terminal-plans]`: pick all phases or non-terminal only, and name the test. (iv) `[question-chip-misread]`: decide whether `presentAssignees` sets a visible marker (for example `word: 'author'`) for `authored`, and write the expected `PresentedAssignees` object into the test line. (v) `[question-third-owner-rule]`: state `ownerOf` is out of scope and why, or add it to `builds:`. (vi) `[question-agent-identity]`: state the limit in the Changelog or Approach. (vii) `[question-story-author-source]`: one sentence on why a story's written `author:` is `assigned` and a plan's git author is `authored`.
2. **Decide the failed author read** and name its test: a failed `planAuthors` read on a card that would fall back yields `Assignee unknown` (the honest form the presentation already has), or the plan states that it yields `Unassigned` and why.
3. **Say that `declaredPerson` replaces only the approver/author step of `planOwner`**, and that the Assignee keeps `handle()`'s as-written answer (`plan-owner.test.ts:24` guards it).
4. **Split the `tests:` comment** into "fail before the change" (declared-author fallback in `plan-card-facts.test.ts`; `planFactsOf` carries `author`; `Authored by @<handle>` via `presentCard` in `card-presentation.test.ts`; a branch-only board-build card with `branchPlanAuthors` set shows the chip) and "regression guards" (undeclared, empty, Assignee-wins, Started-wins, approver-alone, `planOwner` as before).
5. **Replace the Notes' "exhaustive match" reason** with the true one (the schema literal and its only writer and reader belong in one diff), and **add `docs/domain/card-grammar.md:43`** to "Docs to update".
6. **Fix the citations**: `ports/refs.ts:781`, `plan-facts.ts:105`, and cite `board.ts:2971-2973` as the path the four evidence plans take.

None of these change the slice's size or order; they remove the decisions an unattended agent would otherwise make alone.

## What I read and what I ran

Read in the worktree: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md`, `.plot/panels/a-plan-card-names-its-declared-author/panel.md`, the head of `.plot/panels/2026-12-10-a-plan-card-names-its-declared-author/operator.md`.

Read on `origin/main` via `git show`: `packages/domain/src/rules/plan-card-facts.ts` (330-400), `packages/domain/src/rules/plan-owner.ts`, `packages/domain/src/entities/card-facts.ts` (300-335), `packages/domain/src/entities/person.ts` (40-70), `packages/domain/src/rules/ownership.ts` (330-360), `packages/board/src/server/plan-facts.ts` (80-140), `packages/board/src/app/lib/card-presentation.ts` (570-600), `packages/board/src/server/board.ts` (author greps; 2758-2778, 3350-3362, 3455-3500), `packages/board/src/app/lib/agent-rows/delivery-row-facts.ts` (55-80), `packages/board/src/app/lib/agent-rows/mine-filter.ts` (author grep), `docs/domain/card-grammar.md` (38-48), `packages/domain/test/plan-card-facts.test.ts` (1-120), `packages/board/test/unit/two-plans-sharing-a-slug-keep-their-own-facts.test.ts`, test names in `plan-owner.test.ts` and `card-presentation.test.ts`.

Commands:

- `git grep -n "assignedFrom" origin/main -- packages` and `git grep -n "\.assignees\b" origin/main -- packages/board/src packages/fleet/src` (who reads the fact)
- `git grep -n "planAuthors" origin/main -- packages/domain/src/adapters packages/board/test` (fixture support)
- `git grep -n "planFactsOf(" origin/main -- packages/board/src`, `git grep -n "planOwner(" origin/main -- packages`, `git grep -n "CardFactsSchema" origin/main -- packages/board/src`
- `gh pr list --search "Plan:" --state open --limit 60 --json number,title,headRefName`
- `gh pr list --state open --limit 100 --json number,headRefName,files` filtered on the five source files (no hit)
- a loop over `origin/{bug,feature,docs,infra,idea}/*` running `git diff --name-only origin/main...<branch>` filtered on the five source files (no hit), and over `origin/idea/*` grepping each branch's plan file for the file and symbol names (only this plan)
- a loop over `docs/plans/active/` on `origin/main` grepping for the same names (no hit)

No tests were run; no file other than this verdict was written.
