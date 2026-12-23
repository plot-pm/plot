# A plan card names its declared author

> A plan card with no `Assignee:` and no `Started:` record shows as unassigned although the git author of the commit that added the plan is a declared person; the card falls back to that author, where `People` declares the spelling, and says in `assignedFrom` that the name is derived and not written.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:**
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 3
- **Approved:** 2026-12-10, jwloka, plan-PR #4112 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/a-plan-card-names-its-declared-author`
- **Delivered:** 2026-12-10
- **Released:** 2026-12-11, v2.46.0

## Changelog

- A plan card in a non-terminal phase (Draft, Design, Approved, Delivered) with no `Assignee:` and no `Started:` record shows the plan file's git author as its assignee where `People` declares that spelling. Its `assignedFrom` reads `{ source: 'authored' }`, the word `author` stands beside the avatar, and the accessible name and the tooltip read `Authored by @<handle>`.
- The author is the git identity of the commit that added the plan file. An agent that commits under a person's identity makes that person the author, so `author` marks the name as derived from git and not as a claim that the person took the work up.
- A Released, Rejected or Superseded plan keeps today's chip. An undeclared author shows nobody, as before. The approver is still never an assignee.
- A card whose author read failed shows `Assignee unknown`, not `Unassigned`.
- An `Assignee:` line or a `Started:` record still wins over the author.

<!-- Board impact: the plan card's assignee chip, its word and its tooltip change for non-terminal plans with no written assignment; `CardFacts.ownership.assignedFrom` gains a third source. The plan format, the template, the helper scripts and the `docs/plans` layout are unchanged. -->

## Motivation

No issue exists for this defect; `Issue:` stays empty.

The defect showed on 2026-12-10 on four open Draft plans by a declared person (`eins78`; plan PRs #3994, #3939, #3935, #3943). They had no `Assignee:` and no `Started:` record, so their cards showed as unassigned. All four existed only on their branches, so their author comes from the branch-only path (`board.ts:1425` into `branchAuthors` at `:2665`, and `:2971-2973` on the served path), not from the default-branch walk.

Re-measured on `origin/main` at `7693e2aae` on 2026-12-10: a person assigned all four plans by hand the same day (`Assignee: eins78`, commits `plot: assign the plan to eins78`), and every non-terminal plan on `main` (3 Approved, 1 Delivered) and on the 12 open `idea/` branches carries an `Assignee:` or a `Started:` record. **No current card takes the fallback, and the change shows on zero cards today.** The maintainer decided on 2026-12-10 to keep the plan as Could, for two reasons that hold without a live example:

- **The cause remains.** `.plot/templates/plan.md` has no `Assignee:` line, so every future plan written without one starts unassigned until a person commits an assignment by hand. Four such commits landed on `main` since 2026-12-01 and four more on branches on 2026-12-10.
- **A failed author read must not read as unassigned.** The slice makes the card say `Assignee unknown` where the board could not read the author, which no card says today.

**Why a read-side fallback and not an `Assignee:` written at creation:** the template cannot name a person, because the author is unknown when the template is filled in; an `Assignee:` that an agent writes claims that a person took the work up, where the card now says only who wrote the plan; and a fallback also covers a plan whose creator forgot the line. Two rules answer *whose plan is this* and disagree on a plan with no `Assignee:`.

Verified on `origin/main` at `4f27712ec` on 2026-12-10:

- **The card rule stops at `Started:`.** `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:364-371`) takes the `Assignee:` names, else the person on the newest `Started:` record (`newestStart`), else nobody. `assignedFrom` is `assigned`, `started` or `null` (`packages/domain/src/entities/card-facts.ts:321-324`).
- **The Release row rule goes further.** `planOwner` (`packages/domain/src/rules/plan-owner.ts`) takes the Assignee as written, the sprint Owner, then the approver or the author, the last two only where `declaresSpelling` holds. Only Release delivery rows call it (`release-plan-shown.ts`, `packages/board/src/app/lib/agent-rows/delivery-view.ts:1232`).
- **The author is already on the card.** `board.ts:3358-3359` sets `card.author` from `planAuthors`, which `refs.planAuthors` reads in one walk per directory (`packages/domain/src/ports/refs.ts:781`), with the branch-only fallback at `:2665` and `:2972`. `planFactsOf` (`packages/board/src/server/plan-facts.ts:105`) passes `card.assignee` to the domain and drops `card.author`. The card build needs no further git call.
- **A failed author read is silent today.** `board.ts:2770-2771` turns a failed `refs.planAuthors` into an empty map, and `board.ts:1426` does the same for a failed `branchPlanAuthors`. Today no chip reads the author, so the failure shows nowhere.
- **The presentation reads `assignedFrom`.** `presentAssignees` (`packages/board/src/app/lib/card-presentation.ts:579-593`) builds the label and the tooltip from `assignedFrom.source` in a ternary chain with a bare-label fallback. Story and ticket cards write `assigned` only (`story-card-facts.ts:171`, `ticket-card-facts.ts:133`).

## Design

### Approach

- **`[decision-author-fallback]` The card falls back to the declared author in a non-terminal phase.** `planCardFacts` takes an optional `gitAuthor` reading. Where no `Assignee:` names anyone, no `Started:` record exists, the state is `draft`, `design`, `approved` or `delivered`, and `declaredPerson(gitAuthor, directory)` returns a handle, the assignee is that handle and `assignedFrom` is `{ source: 'authored' }`. An undeclared or empty author leaves `assignees` empty and `assignedFrom` `null`, because the author field is free text that can name a bot or a channel.
- **`[decision-order]` The author ranks below the `Started:` record.** A `Started:` record names who took the work up; the author names only who wrote the plan.
- **`[decision-terminal-plans]` A Released, Rejected or Superseded plan keeps today's chip.** Measured on `main` in round 1: 71 terminal plans (50 Released, 15 Rejected, 6 Superseded) have no `Assignee:` and no `Started:` record. Nobody acts on a terminal plan, so an owner chip there is noise and no answer to *who must act*. A Delivered plan still waits on a release, so it takes the fallback. An unread state (`PlanStateSchema` refuses it) takes no fallback.
- **`[decision-agent-identity]` The plan accepts that the author can be an agent under a person's identity, and marks the name as derived.** Measured on `main` in round 1: 1051 of 1063 plan files were added under the git identity `Jan Wloka`, which agents also commit under. The board cannot tell the two apart from git metadata, so the card says what it knows: the name is the author, not an assignment. The Changelog states the limit.
- **`[decision-chip-marker]` The `authored` chip carries a visible word.** `presentAssignees` over `authored` returns `{ kind: 'named', initials, more, label: 'Authored by @<handle>', detail: 'Authored by @<handle>', word: 'author' }`. The word uses the slot that shows `unassigned` today (`Card.tsx:425`); `author` is shorter than `unassigned`, so the footer grows past no width it holds today. The avatar of a derived name differs from a written assignment at a glance and in the accessible name. A tooltip alone would leave the `unassigned` cue gone from nearly every agent-written card with nothing visible in its place, so the word is visible.
- **`[decision-failed-read]` A failed author read shows `Assignee unknown`, on every path that has an author read.** `gitAuthor` is `Known<string>`. Where the fallback would apply and `gitAuthor` is unknown, `assignees` is `{ unknown: 'failed' }` and `assignedFrom` is `null`, which `presentAssignees` already shows as `Assignee unknown`. The board passes `{ value: card.author ?? '' }` where the read that owns the path answered, and `{ unknown: 'failed' }` as follows:
  - **Default-branch plan, own build.** The `refs.planAuthors` read failed (`board.ts:2770`), which `packages/domain/src/workflows/board-inputs.ts:57` already refuses as a whole on the served path.
  - **Branch-only plan, own build.** The `branchPlanAuthors` read for its branch failed (`board.ts:1425-1426`). `BranchPlan` (`board.ts:1182`) gains a failure marker: `author` stays `''` where the read answered and no commit added the file, and is `undefined` where the read failed.
  - **Branch-only plan, served by fleetd.** `readBranchPlans` (`packages/domain/src/workflows/board-card-reads.ts:112-120`) leaves `author` absent where `branchPlanAuthors` failed and writes `''` where the read answered with no entry for the path. `BranchPlansValueSchema` (`packages/domain/src/entities/snapshot.ts:171-181`) already permits an absent `author`, so the snapshot schema and `SNAPSHOT_PROTOCOL` stay as they are; the schema's TSDoc changes to say that absent means a failed read. `board.ts:2971-2973` maps an absent author to `{ unknown: 'failed' }`. This is the path all four motivating plans took.
  - **Plan source path.** `readPlanningClonePlans` (`packages/domain/src/workflows/planning-clone-plans.ts:80-85`) turns a failed `planAuthors` into `{}`. A `Plan source` card with a failed author read keeps showing `Unassigned`; the slice does not change that path, because it holds one read for every plan and no per-card marker. The Notes name it as a known gap.
  - **Working-tree-only plan.** No read covers it, so `gitAuthor` is `{ value: '' }` whatever the `planAuthors` read answered, and it shows no assignee (a regression guard holds this).
  - **Cached list.** `collectBranchPlans` (`board.ts:1465-1500`) caches the list under a key of branch tips. A list that holds a failed author read stays cached, so the card shows `Assignee unknown` until a branch tip moves and the key changes; an uncached list would repeat one git walk per branch on every build.
- **`[decision-reading-name]` The new reading is `gitAuthor`, not `author`.** `PlanCardFactsReadings` already carries `shapeGate.reading.author` (`plan-card-facts.ts:263`), the Shape letter. A top-level `author` holding a git name beside it invites a wrong read.
- **`[decision-approver-never]` The approver stays out.** The TSDoc of `planCardFacts` says the approver is never an assignee, and the plan keeps that. The author wrote the plan and the approver reviewed it, so approval grants no ownership. `planOwner` keeps the approver for the Release row, which asks who must act on a delivery, not who owns the plan; both TSDoc blocks state that difference.
- **`[decision-source-authored]` `assignedFrom` gains `{ source: 'authored' }`.** The schema in `card-facts.ts` adds the literal, so a card tells a written assignment from a derived one. The domain holds the source word and the board's presentation module holds the sentence, as it does for `started`.
- **`[decision-story-author-source]` A story's `author:` stays `assigned`.** A story's `author:` is a field a person writes into the story file, so it is a written assignment (`story-card-facts.ts:171`). A plan's author is git metadata that nobody wrote as an assignment, so it is `authored`.
- **`[decision-no-new-read]` The board passes `card.author` through.** `planFactsOf` adds `gitAuthor` to the readings. `refs.planAuthors` already reads every plan's author in one walk over the plan directory, so the change adds no git call.
- **`[decision-shared-helper]` One helper answers *is this spelling declared* for the approver and the author.** A domain arrow `declaredPerson(raw, directory)` in `packages/domain/src/rules/plan-owner.ts` returns the handle where `declaresSpelling` holds and `''` otherwise. It replaces only `planOwner`'s approver-and-author step. `planOwner`'s Assignee keeps its as-written answer through `handle()`, which `plan-owner.test.ts:24` guards. `planCardFacts` calls `declaredPerson` for its author step. The two rules keep their own order of sources, because their questions differ.
- **`[decision-owner-of-out]` `ownerOf` stays out of this plan.** `ownerOf` (`packages/board/src/app/lib/agent-rows/delivery-row-facts.ts:68-75`) shows the delivery row's person as written, with no declared check, and its TSDoc says so. It feeds delivery rows, not the plan card; a change there changes delivery-row Owner cells, which this plan does not measure. A separate plan can bring it under `declaredPerson`.
- **`[decision-revert]` The change is read-side only.** It writes no file, record or index, and a revert of the slice restores today's chip.

### Open Questions

- [x] `[question-order]` Does the author rank above or below the `Started:` record? Answer: below; see `[decision-order]`.
- [x] `[question-mine-filter]` Does the new chip change any mine-filter result? Answer: no change. The filter reads the card's raw `author` through `ownedFromRow` (`agent-rows/mine-filter.ts:145-148`) and `planOwnership` (`packages/domain/src/rules/ownership.ts:344`), not `facts.ownership`, so an authored card counts as mine today. The slice adds no mine-filter test.
- [x] `[question-branch-only]` Does a branch-only card show the same chip? Answer: yes; the slice adds a board-build test over a branch-only plan (see `[question-branch-only-evidence]`).
- [x] `[question-exhaustive-match]` Does the one-branch decision rest on another reason? Answer: yes. A missing `authored` arm compiles and shows `@handle` with no word and no prefix, so the `presentCard` test over `authored` is the only guard. The slice stays one branch because the schema literal, its one writer and its one reader belong in one diff; the Notes say so.
- [x] `[question-terminal-plans]` Every phase or only non-terminal plans? Answer: non-terminal only; see `[decision-terminal-plans]`.
- [x] `[question-agent-identity]` Does the plan accept that the author can be an agent under a person's identity? Answer: yes, with the limit in the Changelog; see `[decision-agent-identity]`.
- [x] `[question-third-owner-rule]` Is `ownerOf` in scope? Answer: no; see `[decision-owner-of-out]`.
- [x] `[question-branch-only-evidence]` Does `[question-branch-only]` become a named test? Answer: yes; the slice's fail-before list names it.
- [x] `[question-chip-misread]` Is the tooltip enough? Answer: no; the chip carries the word `author` and the label `Authored by @<handle>`; see `[decision-chip-marker]`.
- [x] `[question-story-author-source]` Why do story and plan authors differ? Answer: see `[decision-story-author-source]`.
- [x] `[question-card-grammar-doc]` Does "Docs to update" name `docs/domain/card-grammar.md:43`? Answer: yes, now.
- [x] `[question-test-claims]` Which tests fail before and which are guards? Answer: the slice's `tests:` comment splits them; `presentAssignees` is reached through `presentCard`.
- [x] `[question-citation-drift]` Answer: fixed to `ports/refs.ts:781` and `plan-facts.ts:105`.
- [x] `[question-evidence-gone]` Does the plan proceed although the four motivating plans now carry `Assignee:`? Answer: yes, as Could; the maintainer decided on 2026-12-10. See Motivation.
- [x] `[question-served-failure]` Does a failed branch author read show `Assignee unknown` under fleetd? Answer: yes; see `[decision-failed-read]`.

## Slices

### The card names its declared author

- `bug/a-plan-card-names-its-declared-author` — `planCardFacts` falls back to the declared author in a non-terminal phase with `assignedFrom` `authored`; the schema, the presentation and `planFactsOf` follow; a failed author read shows `Assignee unknown` on the board's own build and under fleetd; `planOwner`'s approver-and-author step and the card share one declared-person helper <!-- builds: the `authored` source in `CardFacts.ownership.assignedFrom` (packages/domain/src/entities/card-facts.ts), the `gitAuthor: Known<string>` reading, the non-terminal fallback and the unknown case in `planCardFacts` (packages/domain/src/rules/plan-card-facts.ts), the `declaredPerson` arrow replacing `planOwner`'s approver-and-author step (packages/domain/src/rules/plan-owner.ts), `gitAuthor` passed in `planFactsOf` with the failed-read flag from the build (packages/board/src/server/plan-facts.ts; packages/board/src/server/board.ts: `BranchPlan` at :1182, :1425-1431, :2769-2775, :2971-2973), `readBranchPlans` leaving `author` absent on a failed read (packages/domain/src/workflows/board-card-reads.ts:112-120) and the schema TSDoc (packages/domain/src/entities/snapshot.ts:171-181), the `authored` arm in `presentAssignees` (packages/board/src/app/lib/card-presentation.ts) --> <!-- tests: FAIL BEFORE THE CHANGE. packages/domain/test/plan-card-facts.test.ts: a Draft plan with no Assignee and no Started record whose `gitAuthor` is declared yields that handle with `assignedFrom` `{ source: 'authored' }` (before: assignees empty); the same plan with `gitAuthor` `{ unknown: 'failed' }` yields assignees `{ unknown: 'failed' }` (before: empty list). plan-owner.test.ts: `declaredPerson` returns the handle for a declared spelling and `''` otherwise (before: no such export). packages/board/test/unit/card-presentation.test.ts, through `presentCard`: an `authored` card presents `{ kind: 'named', initials: 'JW', more: 0, label: 'Authored by @jwloka', detail: 'Authored by @jwloka', word: 'author' }` (before: label `@jwloka`, word null); this is the only guard for the `authored` arm. packages/board/test/unit, a board build over `refsFixture` in the way two-plans-sharing-a-slug-keep-their-own-facts.test.ts builds one: a branch-only plan whose `branchPlanAuthors` names a declared author shows the authored chip (before: unassigned); a build whose `planAuthors` read fails shows `Assignee unknown` on a fallback card (before: Unassigned); a build whose `branchPlanAuthors` read fails shows `Assignee unknown` on a branch-only card (before: Unassigned). packages/domain/test, over `readBranchPlans`: a failed `branchPlanAuthors` leaves `author` absent and an answered read with no entry for the path yields `''` (before: `''` in both). packages/board/test/unit, over the served read with a snapshot entry whose `author` is absent: the card shows `Assignee unknown` (before: Unassigned). REGRESSION GUARDS, which pass before and after under vitest; the domain tsconfig includes `test`, so they compile under `tsc --noEmit -p .` only after `gitAuthor` exists: an undeclared `gitAuthor` yields no assignee and `null`; an empty `gitAuthor` yields none; an Assignee line wins over the author; a Started record wins over the author; a Released, a Rejected and a Superseded plan with a declared author yield no assignee; a Delivered plan with a declared author takes the fallback; an unread state takes none; a working-tree-only plan yields no assignee although the `planAuthors` read failed; `planOwner` answers as before, including plan-owner.test.ts:24 (an undeclared Assignee kept as written); plan-and-story-cards-carry-owner.test.ts ("a plan card with no type and no assignee says so") stays unchanged as the empty-author guard --> → TBD → #4124

## Notes

Created on 2026-12-10 without an issue; the four plans named in Motivation are the evidence. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

Amended 2026-12-10 from panel round 1 (8 amendments).

Amended 2026-12-10 from panel round 2 (7 amendments); approved without a third round by jwloka's decision.

Panel history, kept out of the Design: in round 1 the operator juror's view that the chip needs a visible word won over the correctness juror's view that Changelog wording suffices; the operator and factory-fit jurors placed the failed author read in scope and the correctness juror did not raise it.

Known gap: a `Plan source` card whose `planAuthors` read failed still shows `Unassigned` (`planning-clone-plans.ts:80-85`).

A board-build test over `refsFixture` must put the fallback plan on the fixture's `origin/<default>` to reach `planAuthors`, and must write a `People` line into the temporary repo's `CLAUDE.md`, because `board.ts:3163` reads it.

The slice stays one branch: the schema literal, its one writer (`planCardFacts`) and its one reader (`presentAssignees`) belong in one diff. No exhaustive match ties them: `presentAssignees` ends in a bare-label fallback, so the `presentCard` test over `authored` is the only guard for that arm.

**Docs to update:** the TSDoc of `planCardFacts`, `planOwner`, `declaredPerson`, the `assignedFrom` schema field, `PresentedAssignees.word` (`card-presentation.ts:148`, which names only the empty circle), `AssigneesView` (`Card.tsx:400-404`, the same), `BranchPlansValueSchema` (absent `author` means a failed read), and `docs/domain/card-grammar.md:43`, which today names only a plan's `Assignee:` as the source of its assignees.

**Proposed MoSCoW tier:** Could.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "questionHistory": [],
  "deferredItems": [],
  "categoriesCovered": {
    "technical": false,
    "domain": false,
    "ux": false,
    "nonFunctional": false,
    "tradeOffs": false
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
