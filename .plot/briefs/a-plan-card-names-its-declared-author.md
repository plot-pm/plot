## Implementation brief — a-plan-card-names-its-declared-author

- **Plan (canonical):** [docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md](../../docs/plans/2026-12-10-a-plan-card-names-its-declared-author.md) on `main`
- **Approved:** 2026-12-10, jwloka, plan-PR #4112 merged
- **Branch:** `bug/a-plan-card-names-its-declared-author` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (CI-gated PR). The plan has one slice, so nothing waits on it and it waits on nothing.

### What to build

A plan card in a non-terminal phase (Draft, Design, Approved, Delivered) with no `Assignee:` and no `Started:` record shows as unassigned, although the git author of the commit that added the plan file is often a declared `People` entry. Measured 2026-12-10: four open Draft plans by `eins78` (PRs #3994, #3939, #3935, #3943) showed as unassigned until a person assigned them by hand. The fix reads the author that the board already holds and shows it, marked as derived.

- `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts`, assignees block near `:364`) takes an optional `gitAuthor: Known<string>` reading. With no `Assignee:`, no `Started:` record, state `draft|design|approved|delivered`, and `declaredPerson(gitAuthor, directory)` returning a handle, the assignee is that handle and `assignedFrom` is `{ source: 'authored' }`.
- `CardFacts.ownership.assignedFrom` (`packages/domain/src/entities/card-facts.ts:321-324`) gains the `authored` literal.
- `declaredPerson(raw, directory)` is a new arrow in `packages/domain/src/rules/plan-owner.ts`. It returns the handle where `declaresSpelling` holds and `''` otherwise. It replaces only `planOwner`'s approver-and-author step.
- `presentAssignees` (`packages/board/src/app/lib/card-presentation.ts:579-593`) gets an `authored` arm: `{ kind: 'named', initials, more, label: 'Authored by @<handle>', detail: 'Authored by @<handle>', word: 'author' }`.
- `planFactsOf` (`packages/board/src/server/plan-facts.ts:105`) passes `gitAuthor` from `card.author`. The failed-read flag comes from the build in `board.ts` (see below).
- A failed author read shows `Assignee unknown` (`assignees: { unknown: 'failed' }`, `assignedFrom: null`) on the board's own build and under fleetd. The paths are listed in the plan's `[decision-failed-read]`: `BranchPlan` (`board.ts:1182`) gets a failure marker (`author` `''` where the read answered, `undefined` where it failed); `board.ts:1425-1431` and `:2769-2775` set it; `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts:112-120`) leaves `author` absent on a failed `branchPlanAuthors` and writes `''` on an answered read with no entry; `board.ts:2971-2973` maps an absent author to `{ unknown: 'failed' }`.

### Decisions the plan settles — do not re-derive them

- **Read-side fallback, not an `Assignee:` written at creation.** The template cannot name a person, because the author is unknown when it is filled in. An agent-written `Assignee:` claims that a person took the work up, where the card now says only who wrote the plan. A fallback also covers a plan whose creator forgot the line.
- **The author ranks below `Started:` and below `Assignee:`.** A `Started:` record names who took the work up; the author names who wrote the plan.
- **Terminal plans keep today's chip.** Measured on `main`: 71 terminal plans (50 Released, 15 Rejected, 6 Superseded) have neither field, and nobody acts on them. An unread state (`PlanStateSchema` refuses it) takes no fallback.
- **The author can be an agent under a person's identity.** Measured: 1051 of 1063 plan files were added under the git identity `Jan Wloka`, which agents also commit under. Git metadata cannot separate the two, so the card says `author`, never "assigned". Do not try to detect agents.
- **The visible word `author` is required, not a tooltip alone.** A tooltip-only chip removes the `unassigned` cue from nearly every agent-written card with nothing visible in its place. The word uses the slot at `Card.tsx:425` that shows `unassigned` today; it is shorter, so the footer grows past no width it holds today.
- **The reading is `gitAuthor`, not `author`.** `PlanCardFactsReadings` already holds `shapeGate.reading.author` (the Shape letter, `plan-card-facts.ts:263`).
- **The approver stays out of the card.** `planCardFacts`' TSDoc says the approver is never an assignee; approval grants no ownership. `planOwner` keeps the approver for the Release row, which asks who must act on a delivery. Both TSDoc blocks state that difference.
- **A story's `author:` stays `assigned`** (`story-card-facts.ts:171`): a person writes it into the story file. A plan's author is git metadata, so it is `authored`.
- **`ownerOf` (`delivery-row-facts.ts:68-75`) is out.** It feeds delivery rows with no declared check; a separate plan can bring it under `declaredPerson`.
- **No new git call.** `refs.planAuthors` already reads every plan's author in one walk; `board.ts:3358-3359` sets `card.author`; `planFactsOf` currently drops it.
- **`planOwner`'s Assignee step keeps its as-written answer** through `handle()`; `plan-owner.test.ts:24` guards it.
- **`Plan source` cards are a known gap.** `readPlanningClonePlans` (`planning-clone-plans.ts:80-85`) turns a failed `planAuthors` into `{}`; that path keeps showing `Unassigned`. Do not change it.
- **A working-tree-only plan shows no assignee** (`gitAuthor` is `{ value: '' }`), whatever the `planAuthors` read answered.
- **No snapshot schema change.** `BranchPlansValueSchema` (`snapshot.ts:171-181`) already permits an absent `author`; `SNAPSHOT_PROTOCOL` stays. Only the schema's TSDoc changes: absent means a failed read.
- **The cached list stays cached.** `collectBranchPlans` (`board.ts:1465-1500`) caches under a key of branch tips; a list holding a failed read stays cached until a tip moves. An uncached list would repeat one git walk per branch per build.
- **The mine filter is unchanged.** It reads the card's raw `author` through `ownedFromRow` and `planOwnership`, not `facts.ownership`. Add no mine-filter test.
- **The change writes no file, record or index.** A revert restores today's chip.
- Carried over: absent is not false — an unread author is `unknown`, never "no author"; read exit codes, not emptiness.

### Done when

The plan's `## Done when` list is the specification (its slice `tests:` comment splits fail-before tests from regression guards). Assertions that exist because a naive implementation would pass without them:

- `card-presentation.test.ts`, through `presentCard`, over an `authored` card: the only guard for the `authored` arm. A missing arm compiles and shows `@handle` with no word and no prefix.
- The failed-read tests over the three paths (own build default-branch, own build branch-only, served by fleetd with an absent snapshot `author`). A fix on the own build alone passes the first two and misses all four motivating plans, which took the served path.
- `readBranchPlans`: failed read leaves `author` absent; answered read with no entry yields `''`. Before the change both yield `''`.
- Regression guards: undeclared or empty `gitAuthor` shows nothing; `Assignee:` and `Started:` each win; Released, Rejected and Superseded take no fallback; Delivered does; the unread state takes none; the working-tree-only plan shows none.
- A board-build test over `refsFixture` must put the plan on the fixture's `origin/<default>` to reach `planAuthors`, and must write a `People` line into the temporary repo's `CLAUDE.md`, because `board.ts:3163` reads it. Build it the way `two-plans-sharing-a-slug-keep-their-own-facts.test.ts` does.

Plus: update the TSDoc and docs the plan names under "Docs to update" (`planCardFacts`, `planOwner`, `declaredPerson`, the `assignedFrom` field, `PresentedAssignees.word`, `AssigneesView`, `BranchPlansValueSchema`, `docs/domain/card-grammar.md:43`). Add a changeset in `.changeset/` for package `'plot'`, description first, `plan:` line and `bumps:` block last. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`). Write TSDoc as factual API documentation, with no decision history. Every function you write is an arrow.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The change touches no `.sh` file; if that changes, `scripts/check-shell-lines.sh` refuses a longer shell, so pay for growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/plan-card-facts.ts`, `plan-owner.ts`, `packages/domain/src/entities/card-facts.ts`, `snapshot.ts` (TSDoc only), `packages/domain/src/workflows/board-card-reads.ts`, `packages/board/src/server/board.ts` (the lines named above), `plan-facts.ts`, `packages/board/src/app/lib/card-presentation.ts`, `Card.tsx` (TSDoc only), their tests, `docs/domain/card-grammar.md` and one changeset.

Verified at dispatch: no other branch in flight touches these files — `origin/main` carries no commit on them since the plan's approval (`7a661325e`). The old `.plot/briefs/a-plan-card-names-its-owners.md` concerns the earlier `OwnedRow` wiring and is already merged.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
