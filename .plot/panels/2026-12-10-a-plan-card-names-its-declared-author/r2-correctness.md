# Round 2 verdict: correctness

Subject: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md` at `6e3fda68b`, compared with `origin/main` at `4f27712ec`.

Position: amend

## (a) Defect on current origin/main

The defect is true. `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:361-371`) stops at `Assignee:` then `newestStart`; `assignedFrom` holds only `assigned` and `started` (`entities/card-facts.ts:321-324`). `board.ts:3358-3359` sets `card.author`, and `planFactsOf` (`server/plan-facts.ts:105-140`) passes `card.assignee` and drops `card.author`.

Every cited line re-read on `origin/main` holds: `board.ts:1425-1426` (branch author read, failure to an empty map), `:2665` (`branchAuthors.set`), `:2770-2771` (`refs.planAuthors`, failure to an empty map), `:2971-2973` (served branch-only authors), `:3358-3359`; `ports/refs.ts:781`; `plan-card-facts.ts:263` (`shape.reading.author`); `card-presentation.ts:579-593` (`presentAssignees`, ternary chain with bare-label fallback); `Card.tsx:425` (the `data-assignee-word` slot); `story-card-facts.ts:171`; `ticket-card-facts.ts:133`; `delivery-row-facts.ts:68-75` (`ownerOf`, "as written"); `agent-rows/mine-filter.ts:145-148`; `delivery-view.ts:1232`; `plan-owner.test.ts:24`; `docs/domain/card-grammar.md:43`.

Two citations name a file without its directory and resolve to a non-obvious package: `board-inputs.ts:57` is `packages/domain/src/workflows/board-inputs.ts:57` (no such file under `packages/board/src/server/`), and `ownership.ts:344` is `packages/domain/src/rules/ownership.ts:344`. Both lines say what the plan claims. No citation is false.

The only reader of `facts.ownership.assignees` and `assignedFrom` in `packages/*/src` is `card-presentation.ts:735`; no exhaustive `switch` matches `source`, so the Notes' corrected reason is true. The mine filter reads `card.author` through `ownedFromCard` (`mine-filter.ts:169-170`) and `ownedFromRow`, never the facts, so `[question-mine-filter]` "no change" holds.

## (b) Approach

The mechanism is sound and inside the layering rule: the domain takes `gitAuthor` as a value reading, the board passes a field it already holds, no spawn or git call is added, and `declaredPerson` is a domain arrow. `declaredPerson(approver) || declaredPerson(author)` is equivalent to `planOwner`'s current `.find(... declaresSpelling)` over `[approver, author]`, so the narrowed replacement keeps `planOwner`'s answers, and `handle()` keeps the as-written Assignee (`plan-owner.test.ts:24`).

**`[decision-failed-read]` states a false claim about the served path.** It says "The served path needs no change: `board-inputs.ts:57` refuses the whole build where the snapshot's `authors` answer is unread." That holds only for the default-branch authors. A branch-only plan on the served path takes its author from the snapshot's `branchPlans` entry, which the domain's `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts:112-120`) writes as `''` both where `branchPlanAuthors` failed and where no adding commit exists (`if (read.ok) authors.set(...)`, then `?? ''`). `BranchPlansValueSchema` (`entities/snapshot.ts:171-181`) documents `author` as "`''` or absent where no author was read", so the two cases are indistinguishable at `board.ts:2971-2973`. fleetd builds that snapshot (`packages/fleet/src/shared/fleet-scan.ts:768`). So with fleetd running, a failed branch author read on any of the four motivating plans still shows `Unassigned`, not `Assignee unknown`, which is exactly the case amendment 2 targets on exactly the path Motivation names. Not a regression against today, but the plan claims a behaviour the slice does not build.

**A third author source is silent too and unmentioned.** `withPlanningClone` (`board.ts:3045-3050`) reads plans through `readPlanningClonePlans`, which turns a failed `planAuthors` into `{}` (`packages/domain/src/workflows/planning-clone-plans.ts:81-85`). A `Plan source` card with a failed author read shows `Unassigned` after the change.

**A local-only plan reads `Assignee unknown` when the default-branch read fails.** The decision marks `{ unknown: 'failed' }` "where the default-branch `refs.planAuthors` read failed and the path has no branch author". A working-tree-only plan never has an author (`board.ts:2766-2768`), yet it would read unknown on that failure. Defensible (the read did fail), but the implementer must know it is intended.

**How the flag travels is underspecified but followable.** `planFactsOf` reads `card` and `extras`; the failed-read flag must pass through `reads` from `readOwnEstate` (`board.ts:2556`) and `readServedEstate` (`:2954`) into `factsExtras` (`:3194`, `:3458`). The builds comment names `board.ts:1425-1426` and `:2769-2775` but not the `reads` struct; an implementer can find it.

**Persisted text carries panel history.** `[decision-chip-marker]` ("The operator juror's view wins over the correctness juror's ...") and `[decision-failed-read]` ("Two of three jurors ... its silence loses") narrate review history inside the Design. CLAUDE.md asks persisted text to state current behaviour; the reason belongs in the Notes or the panel file.

## (c) Slices and tests

One branch is buildable in one PR: five source files plus the board-build wiring.

Fail-before claims, checked against current code:

- Draft plan, declared `gitAuthor`, expects handle and `authored`: fails before (no reading, assignees empty). True.
- Same plan with `gitAuthor` `{ unknown: 'failed' }` expects `{ unknown: 'failed' }`: fails before. True.
- `declaredPerson` exists: fails before (no export). True.
- `presentCard` over `authored` expects `{ kind: 'named', initials: 'JW', more: 0, label: 'Authored by @jwloka', detail: 'Authored by @jwloka', word: 'author' }`: today the arm falls to `label` `@jwloka`, `detail` `@jwloka`, `word: null`, so it fails before. `initialsOf('jwloka')` is `JW`. True. Note: before the change a fixture with `source: 'authored'` does not satisfy the `CardFacts` type, so the test fails at typecheck too; at runtime it fails on the assertion.
- Board build, branch-only plan with a declared branch author shows the chip: fails before. True on the local `buildBoard` path that `two-plans-sharing-a-slug-keep-their-own-facts.test.ts:51` uses. That test passes no `People`; the new test needs a sandbox `CLAUDE.md` declaring the spelling, since `people(opts)` (`board.ts:3163`) reads it. Worth one clause in the test line.
- Board build with `planAuthors` failing shows `Assignee unknown`: fails before. True on the local path (`refsFixture` supports `failing: ['planAuthors']`, `refs-fixture.ts:181`). No test covers the served path, consistent with the false claim above.

Regression guards: the undeclared, empty, Assignee-wins, Started-wins and terminal-state cases pass before at runtime because `planCardFacts` ignores the unknown key. They do not pass `tsc --noEmit -p .` before the change, because `packages/domain/tsconfig.json` includes `test` and `gitAuthor` is an excess property. "Pass before" is true for vitest only; harmless, but the label overstates.

`plan-and-story-cards-carry-owner.test.ts` stays unchanged: it passes no author and no state, so it guards the empty case only weakly (an unread state takes no fallback regardless of author). `plan-card-grammar.browser.test.ts:85-88` expects `Unassigned` on a card with no `author` field; it stays green.

## (d) Round-1 amendments

1. Applied. Every Open Question is answered in the Approach and checked; `[question-mine-filter]` cites `mine-filter.ts:145-148` and `ownership.ts:344`, both true.
2. Applied with a new defect. The local path is covered and tested; the served path's branch-only case and the planning-clone path still show `Unassigned`, and the plan states the served path "needs no change", which is false for branch-only plans (see (b)).
3. Applied. `declaredPerson` replaces only the approver-and-author step; `ownerOf` is out with a reason.
4. Applied. The reading is `gitAuthor`.
5. Applied. The tests comment is split; the approver-alone case is gone; the "`planFactsOf` carries the author" case is covered by the two board-build tests rather than a direct one, which suffices.
6. Applied. The Notes give the true reason and name the `presentCard` test as the only guard.
7. Applied. `card-grammar.md:43` is listed, both citations fixed, the branch-only path stated.
8. Applied as `[decision-revert]`.

## (e) Amendments still needed

1. Correct `[decision-failed-read]` for the served path. Either make the slice carry the failure (for example `readBranchPlans` leaves `author` absent where `branchPlanAuthors` failed and `''` where no adding commit exists, as `BranchPlansValueSchema` already permits, and `board.ts:2971-2973` maps absent to `{ unknown: 'failed' }`), with a test; or delete "The served path needs no change" and state that on the served path a failed branch author read still shows `Unassigned`.
2. Name the planning-clone path (`planning-clone-plans.ts:84`): carry its failure, or state that it still shows `Unassigned`.
3. State that a working-tree-only plan reads `Assignee unknown` when the default-branch read fails, or exclude it.
4. Qualify `board-inputs.ts:57` as `packages/domain/src/workflows/board-inputs.ts:57`.
5. Move the juror narration out of `[decision-chip-marker]` and `[decision-failed-read]` into the Notes; keep the decision and its reason in the Approach.

## What I read and ran

Read: the plan at `6e3fda68b`; `panel.md`, `correctness.md`, `operator.md`, `factory-fit.md` in the panel directory. On `origin/main` (`4f27712ec`) via `git show`: `packages/domain/src/rules/plan-card-facts.ts` (87-170, 240-280, 340-430), `entities/card-facts.ts` (42, 305-335), `rules/plan-owner.ts` (whole), `entities/person.ts` (43-59), `workflows/board-inputs.ts` (40-75), `workflows/board-card-reads.ts` (70-130), `workflows/planning-clone-plans.ts` (60-90), `entities/snapshot.ts` (168-185), `ports/refs.ts` (776-784), `packages/board/src/server/board.ts` (1415-1435, 2655-2675, 2760-2780, 2960-2980, 3155-3170, 3350-3365), `server/plan-facts.ts` (60-140), `app/lib/card-presentation.ts` (560-600), `app/components/Card.tsx` (415-432), `rules/story-card-facts.ts` (168-173), `rules/ticket-card-facts.ts` (130-135), `agent-rows/delivery-row-facts.ts` (60-76), `agent-rows/mine-filter.ts` (140-173), `agent-rows/delivery-view.ts` (1229-1234), `packages/domain/test/plan-owner.test.ts` (18-30), `packages/board/test/unit/plan-and-story-cards-carry-owner.test.ts`, `packages/board/test/integration/plan-card-grammar.browser.test.ts` (grep), `two-plans-sharing-a-slug-keep-their-own-facts.test.ts` (grep), `docs/domain/card-grammar.md` (41-45), `packages/domain/tsconfig.json`.

Ran: `git fetch -q origin`; `git rev-parse origin/main`; `git grep` over `assignedFrom`, `ownership.assignees`, `planOwner`, `readBranchPlans`, `branchPlanAuthors`, `PlanStateSchema`, `Unassigned`/`unassigned` in tests; `git diff --stat` of the branch against `origin/main` and against round-1 head `9587cff56`.

No test was run. The worktree has no `node_modules` (`ls node_modules packages/domain/node_modules` fails), and the main checkout has no `node_modules/.bin/vitest`. Every fails-first and regression-guard judgement above comes from reading the code.
