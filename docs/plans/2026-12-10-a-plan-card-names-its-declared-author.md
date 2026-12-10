# A plan card names its declared author

> A plan card with no `Assignee:` and no `Started:` record shows as unassigned although the git author of the commit that added the plan is a declared person; the card falls back to that author, where `People` declares the spelling, and says in `assignedFrom` that the name is derived and not written.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:**
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 3

## Changelog

- A plan card in a non-terminal phase (Draft, Design, Approved, Delivered) with no `Assignee:` and no `Started:` record shows the plan file's git author as its assignee where `People` declares that spelling. Its `assignedFrom` reads `{ source: 'authored' }`, the word `author` stands beside the avatar, and the accessible name and the tooltip read `Authored by @<handle>`.
- The author is the git identity of the commit that added the plan file. An agent that commits under a person's identity makes that person the author, so `author` marks the name as derived from git and not as a claim that the person took the work up.
- A Released, Rejected or Superseded plan keeps today's chip. An undeclared author shows nobody, as before. The approver is still never an assignee.
- A card whose author read failed shows `Assignee unknown`, not `Unassigned`.
- An `Assignee:` line or a `Started:` record still wins over the author.

<!-- Board impact: the plan card's assignee chip, its word and its tooltip change for non-terminal plans with no written assignment; `CardFacts.ownership.assignedFrom` gains a third source. The plan format, the template, the helper scripts and the `docs/plans` layout are unchanged. -->

## Motivation

No issue exists for this defect; `Issue:` stays empty.

Measured on 2026-12-10: four open Draft plans by a declared person (`eins78`; plan PRs #3994, #3939, #3935, #3943) have no `Assignee:` and no `Started:` record, and their cards show as unassigned. All four exist only on their branches, so their author comes from the branch-only path (`board.ts:1425` into `branchAuthors` at `:2665`, and `:2971-2973` on the served path), not from the default-branch walk. Two rules answer *whose plan is this* and disagree on those plans.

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
- **`[decision-chip-marker]` The `authored` chip carries a visible word.** `presentAssignees` over `authored` returns `{ kind: 'named', initials, more, label: 'Authored by @<handle>', detail: 'Authored by @<handle>', word: 'author' }`. The word uses the slot that shows `unassigned` today (`Card.tsx:425`); `author` is shorter than `unassigned`, so the footer grows past no width it holds today. The avatar of a derived name differs from a written assignment at a glance and in the accessible name. The operator juror's view wins over the correctness juror's, which treated the question as Changelog wording only: a tooltip alone leaves the `unassigned` cue gone from nearly every agent-written card with nothing visible in its place.
- **`[decision-failed-read]` A failed author read shows `Assignee unknown`.** `gitAuthor` is `Known<string>`. The board passes `{ value: card.author ?? '' }` where the read that owns the path answered, and `{ unknown: 'failed' }` where the default-branch `refs.planAuthors` read failed (`board.ts:2770`) and the path has no branch author, or where that plan's branch `branchPlanAuthors` read failed (`board.ts:1425-1426`). Where the fallback would apply and `gitAuthor` is unknown, `assignees` is `{ unknown: 'failed' }` and `assignedFrom` is `null`, which `presentAssignees` already shows as `Assignee unknown`. The served path needs no change: `board-inputs.ts:57` refuses the whole build where the snapshot's `authors` answer is unread. Two of three jurors (operator, factory-fit) placed this case in scope; the correctness juror did not raise it, and its silence loses because the change is what makes the failure visible.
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
- [x] `[question-mine-filter]` Does the new chip change any mine-filter result? Answer: no change. The filter reads the card's raw `author` through `ownedFromRow` (`agent-rows/mine-filter.ts:145-148`) and `planOwnership` (`ownership.ts:344`), not `facts.ownership`, so an authored card counts as mine today. The slice adds no mine-filter test.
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

## Slices

### The card names its declared author

- `bug/a-plan-card-names-its-declared-author` — `planCardFacts` falls back to the declared author in a non-terminal phase with `assignedFrom` `authored`; the schema, the presentation and `planFactsOf` follow; a failed author read shows `Assignee unknown`; `planOwner`'s approver-and-author step and the card share one declared-person helper <!-- builds: the `authored` source in `CardFacts.ownership.assignedFrom` (packages/domain/src/entities/card-facts.ts), the `gitAuthor: Known<string>` reading, the non-terminal fallback and the unknown case in `planCardFacts` (packages/domain/src/rules/plan-card-facts.ts), the `declaredPerson` arrow replacing `planOwner`'s approver-and-author step (packages/domain/src/rules/plan-owner.ts), `gitAuthor` passed in `planFactsOf` with the failed-read flag from the build (packages/board/src/server/plan-facts.ts, packages/board/src/server/board.ts:1425-1426, :2769-2775), the `authored` arm in `presentAssignees` (packages/board/src/app/lib/card-presentation.ts) --> <!-- tests: FAIL BEFORE THE CHANGE. packages/domain/test/plan-card-facts.test.ts: a Draft plan with no Assignee and no Started record whose `gitAuthor` is declared yields that handle with `assignedFrom` `{ source: 'authored' }` (before: assignees empty); the same plan with `gitAuthor` `{ unknown: 'failed' }` yields assignees `{ unknown: 'failed' }` (before: empty list). plan-owner.test.ts: `declaredPerson` returns the handle for a declared spelling and `''` otherwise (before: no such export). packages/board/test/unit/card-presentation.test.ts, through `presentCard`: an `authored` card presents `{ kind: 'named', initials: 'JW', more: 0, label: 'Authored by @jwloka', detail: 'Authored by @jwloka', word: 'author' }` (before: label `@jwloka`, word null); this is the only guard for the `authored` arm. packages/board/test/unit, a board build over `refsFixture` in the way two-plans-sharing-a-slug-keep-their-own-facts.test.ts builds one: a branch-only plan whose `branchPlanAuthors` names a declared author shows the authored chip (before: unassigned); a build whose `planAuthors` read fails shows `Assignee unknown` on a fallback card (before: Unassigned). REGRESSION GUARDS, which pass before and after: an undeclared `gitAuthor` yields no assignee and `null`; an empty `gitAuthor` yields none; an Assignee line wins over the author; a Started record wins over the author; a Released, a Rejected and a Superseded plan with a declared author yield no assignee; `planOwner` answers as before, including plan-owner.test.ts:24 (an undeclared Assignee kept as written); plan-and-story-cards-carry-owner.test.ts ("a plan card with no type and no assignee says so") stays unchanged as the empty-author guard --> → TBD

## Notes

Created on 2026-12-10 without an issue; the four plans named in Motivation are the evidence. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

Amended 2026-12-10 from panel round 1 (8 amendments).

The slice stays one branch: the schema literal, its one writer (`planCardFacts`) and its one reader (`presentAssignees`) belong in one diff. No exhaustive match ties them: `presentAssignees` ends in a bare-label fallback, so the `presentCard` test over `authored` is the only guard for that arm.

**Docs to update:** the TSDoc of `planCardFacts`, `planOwner`, `declaredPerson` and the `assignedFrom` schema field, and `docs/domain/card-grammar.md:43`, which today names only a plan's `Assignee:` as the source of its assignees.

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
