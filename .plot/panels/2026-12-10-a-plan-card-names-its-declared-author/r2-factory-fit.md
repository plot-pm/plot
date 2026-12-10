# Factory-fit juror, round 2

Position: amend

Lens: can an unattended fleet agent build the slice from the plan alone in one PR; is it sized and ordered right; does an open question or unstated decision block it; does it collide with open plan PRs or open branches.

Subject: `docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md` at `origin/idea/a-plan-card-names-its-declared-author` (`6e3fda68b`), compared with `origin/main` at `4f27712ec`.

## (a) Defect statement on current origin/main

The code defect is true. `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:361-371`) stops at `Assignee:` then the newest `Started:` record. `assignedFrom` holds only `assigned` and `started` (`entities/card-facts.ts:321-324`). `board.ts:3358-3359` sets `card.author`, and `planFactsOf` (`server/plan-facts.ts:105-140`) does not pass it. `presentAssignees` is at `card-presentation.ts:579-593`; `Card.tsx:425` is the `word` slot; `shapeGate.reading.author` is at `plan-card-facts.ts:263`; `plan-owner.test.ts:24` is the undeclared-Assignee test; `story-card-facts.ts:171`, `ticket-card-facts.ts:133`, `delivery-view.ts:1232`, `mine-filter.ts:145-148`, `ownership.ts:344`, `delivery-row-facts.ts:68-75`, `card-grammar.md:43`, `ports/refs.ts:781`, `board.ts:1425-1426`, `:2665`, `:2769-2775` and `:2971-2973` all read as cited.

The measured evidence is false on current origin. All four motivating plans now carry `Assignee: eins78`: commits "plot: assign the plan to eins78" by Jan Wloka at 2026-12-10 15:24 on `idea/docs-site`, `feature/the-board-serves-under-a-path`, `idea/the-board-installs-as-an-app` and `idea/plot-runs-as-typescript-on-node-26`. I measured every non-terminal plan on `origin/main` (3 Approved, 1 Delivered) and every plan on an open `idea/*` branch (12): each has an `Assignee:` or a `Started:` record. Today the fallback applies to zero cards. The cause still holds: the project template `.plot/templates/plan.md` has no `Assignee:` line, so every new plan starts unassigned until a person commits an assignment by hand (`git log origin/main --since=2026-12-01` shows four "plot: assign … to jwloka" commits, and today adds four more on branches). The Motivation must say this; as written, a reader checks the four PRs and finds the defect gone.

One citation is ambiguous: `board-inputs.ts:57` is `packages/domain/src/workflows/board-inputs.ts:57`, not a board file. The line itself (`plans.value.authors.state !== 'read'`) reads as claimed.

## (b) Approach

The mechanism stays inside the layering rule: the rule and the helper are domain arrows, the board passes a reading, and no new git call is added. Only `card-presentation.ts:735` reads `facts.ownership`, and `PresentedAssignees.word` is typed `string | null`, so `'author'` needs no type change. `mock-fleet.ts:502` also calls `planFactsOf`; it passes an empty directory, so its cards stay unchanged.

`[decision-failed-read]` holds a false claim. It says "The served path needs no change: board-inputs.ts:57 refuses the whole build where the snapshot's `authors` answer is unread." That check covers only the default-branch authors. Branch-only plans on the served path come from fleetd's `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts:113-120`), which drops a failed `branchPlanAuthors` read and writes `author: ''`, and `BranchPlansValueSchema` (`entities/snapshot.ts:175-179`) has no field for a failed read. So while fleetd runs (the normal path, and the path all four motivating plans took), a failed branch author read still shows `Unassigned`. Closing that gap needs a snapshot schema change and a `SNAPSHOT_PROTOCOL` bump, which would grow the slice. The plan must either scope it out by name or include it; an agent that reads the current sentence assumes the served path is covered.

## (c) Slices, tests, size, order

One branch is the right size. The domain and presentation changes are small. The board threading touches more than the `builds:` comment names: the `BranchPlan` interface (`board.ts:1182-1191`, `author: string` with no failure field), its push at `:1431`, the `branchAuthors` map at `:2632-2665`, the `planAuthors` read at `:2769-2775`, the estate reads at `:3160`, the per-path facts extras behind `:3519`, and `PlanFactsExtras` in `plan-facts.ts`. An agent can find these by following the data, so this does not block, but the list understates the diff.

Two decisions remain unstated and an agent will hit both:

- `collectBranchPlans` (`board.ts:1465-1500`) caches the `readBranchPlans` result under a key of branch tips. With the change, a failed branch author read is cached too, and the card shows `Assignee unknown` until some branch tip moves. The plan must say whether a list holding a failed read is cached.
- A working-tree-only plan has no author read at all (`board.ts:2765-2768`). Under the rule "the default-branch read failed and the path has no branch author", such a plan shows `Assignee unknown` when `planAuthors` fails, although no read covers it. The plan must say it gets `{ value: '' }`. `two-plans-sharing-a-slug-keep-their-own-facts.test.ts`, the named model for the new board-build tests, builds only from working-tree plans with `refsFixture({})`, so a test modelled on it must put the fallback plan on the fixture's `origin/<default>` to reach `planAuthors`, and must write a `People` line into the temporary repo's `CLAUDE.md` (`board.ts:3163` reads it).

The fail-before labels hold on reading. The domain fallback test, the unknown-reading test, the `declaredPerson` export test, the `presentCard` test (before the change: label `@jwloka`, detail `@jwloka`, word `null`), the branch-only build test and the failed-read build test each fail on `main` and pass after. The regression guards (undeclared, empty, Assignee wins, Started wins, three terminal states, `planOwner` unchanged, the existing empty-author card test) pass on `main`. Two decided behaviours have no test: a Delivered plan takes the fallback, and an unread state takes none.

Collisions: none that conflicts. `gh pr list` shows 16 open PRs. A diff loop over their heads and over every unmerged `bug/`, `feature/`, `infra/`, `docs/` and `sprint/` branch against the touched files finds one hit: `feature/the-board-serves-under-a-path` (#3943, draft) changes `board.ts` only in hunks from line 3921 to 4062 (the plan and story page renderers), far from the lines this slice changes. No other open plan file names `planCardFacts`, `assignedFrom`, `presentAssignees`, `planOwner`, `plan-facts.ts` or the author reads.

## (d) Round-1 amendments

1. Applied: every Open Question is checked off with an answer in the Approach, and `[question-mine-filter]` reads "no change" with the right citations.
2. Applied with a new problem: the failed read and its tests are stated, but the served-path claim is false for branch-only plans (see (b)), the cache and working-tree cases are unstated (see (c)), and the `board-inputs.ts:57` path is ambiguous.
3. Applied: `declaredPerson` replaces only the approver-and-author step, the Assignee keeps `handle()`, and `ownerOf` is out with a reason.
4. Applied: the reading is `gitAuthor`.
5. Applied: the `tests:` comment splits fail-before from guards, and the approver-alone case is gone.
6. Applied: the Notes give the true reason and name the `presentCard` test as the only guard.
7. Applied: `card-grammar.md:43` is in the docs list, the citations are fixed, and Motivation names the branch-only path. The four-plan measurement it rests on is now false (see (a)).
8. Applied: `[decision-revert]` states the change is read-side only.

## (e) Amendments before approval

1. Re-measure the Motivation on current origin. State that the four plans were assigned by hand on 2026-12-10 and that no live plan takes the fallback today. Name the cause that remains (the template has no `Assignee:` line, so assignment is a hand commit) and say why a read-side fallback beats writing `Assignee:` at creation. A person decides whether a Could-tier fix for zero current cards proceeds.
2. Correct `[decision-failed-read]`: the served path checks only default-branch authors. Either state that a failed branch author read under fleetd still shows `Unassigned` (fleetd's `board-card-reads.ts:113-120` writes `''`, and the snapshot schema has no failure field), out of scope with that reason, or add the snapshot change to the slice.
3. Write the full path `packages/domain/src/workflows/board-inputs.ts:57`.
4. State whether `collectBranchPlans` caches a plan list that holds a failed author read, and add `BranchPlan` (`board.ts:1182`) to the `builds:` comment.
5. State that a working-tree-only plan reads `gitAuthor: { value: '' }` whatever the `planAuthors` read answered, and add it as a regression guard.
6. Add guards for a Delivered plan taking the fallback and an unread state taking none.

## What I read and ran

I ran git and gh commands only. I ran no tests, and the fail-before verdicts come from reading the code.

Read: the plan in the worktree; `.plot/panels/2026-12-10-a-plan-card-names-its-declared-author/panel.md` and `factory-fit.md`. On `origin/main` via `git show`: `plan-card-facts.ts` (225-270, 340-400), `card-facts.ts` (310-330), `plan-owner.ts`, `plan-owner.test.ts` (20-28), `plan-facts.ts` (100-145), `card-presentation.ts` (137-150, 575-595), `Card.tsx` (405-428, grep 589-590), `board.ts` (1180-1192, 1380-1431, 1445-1505, 2660-2668, 2765-2776, 2935-2975, 3160-3166, 3355-3360, author greps), `ports/refs.ts` (778-783), `workflows/board-inputs.ts` (40-70), `workflows/board-card-reads.ts` (author lines), `entities/snapshot.ts` (165-190), `fleet.ts` (8240-8260), `story-card-facts.ts:169-172`, `ticket-card-facts.ts:131-134`, `delivery-view.ts:1230-1233`, `mine-filter.ts:144-149`, `ownership.ts:342-345`, `delivery-row-facts.ts:66-76`, `card-grammar.md:43`, `two-plans-sharing-a-slug-keep-their-own-facts.test.ts`, `scripts/check-card-presentation.sh` (head), `.plot/templates/plan.md` (head).

Commands: `git fetch -q origin`; `git grep` for callers of `planCardFacts(`/`planFactsOf(`, for `readBranchPlans`, `branchPlanAuthors`, `PresentedAssignees` and presented-assignee readers; `gh pr list --state open --limit 150 --json number,headRefName,title,isDraft`; a loop of `git diff --name-only origin/main...<head>` over the 16 PR heads and over every unmerged `origin/{bug,feature,infra,docs,sprint}/*` branch, filtered on the touched files; `git diff` hunk headers for `feature/the-board-serves-under-a-path` on `board.ts`; a loop over `origin/idea/*` plan files grepping for the symbols; the `Assignee`/`Started`/`State` lines of the four motivating plans and their last three commits; a loop over all 861 plan files on `origin/main` counting states and listing non-terminal plans' owner fields; the same over every unmerged `origin/idea/*` plan; `git log origin/main --since=2026-12-01` filtered on "assign".
