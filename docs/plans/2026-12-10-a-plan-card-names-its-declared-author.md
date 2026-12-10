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
- **Rounds:** 1

## Changelog

- A plan card with no `Assignee:` and no `Started:` record shows the plan file's git author as its assignee where `People` declares that spelling. Its `assignedFrom` reads `{ source: 'authored' }` and its tooltip reads `Authored by @<handle>`.
- An undeclared author shows nobody, as before. The approver is still never an assignee.
- An `Assignee:` line or a `Started:` record still wins over the author.

<!-- Board impact: the plan card's assignee chip and tooltip change for plans with no written assignment; `CardFacts.ownership.assignedFrom` gains a third source. The plan format, the template, the helper scripts and the `docs/plans` layout are unchanged. -->

## Motivation

No issue exists for this defect; `Issue:` stays empty.

Measured on 2026-12-10: four open Draft plans by a declared person (`eins78`; plan PRs #3994, #3939, #3935, #3943) have no `Assignee:` and no `Started:` record, and their cards show as unassigned. Two rules answer *whose plan is this* and disagree on those plans.

Verified on `origin/main` at `f4a3f77a4` on 2026-12-10:

- **The card rule stops at `Started:`.** `planCardFacts` (`packages/domain/src/rules/plan-card-facts.ts:364-371`) takes the `Assignee:` names, else the person on the newest `Started:` record (`newestStart`), else nobody. `assignedFrom` is `assigned`, `started` or `null` (`packages/domain/src/entities/card-facts.ts:321`).
- **The Release row rule goes further.** `planOwner` (`packages/domain/src/rules/plan-owner.ts`) takes the Assignee, the sprint Owner, then the approver or the author, the last two only where `declaresSpelling` holds. Only Release delivery rows call it (`release-plan-shown.ts`, `packages/board/src/app/lib/agent-rows/delivery-view.ts:1232`).
- **The author is already on the card.** `board.ts:3358-3359` sets `card.author` from `planAuthors`, which `refs.planAuthors` reads in one walk per directory (`packages/domain/src/ports/refs.ts:767`), with the branch-only fallback at `:2665` and `:2972`. `planFactsOf` (`packages/board/src/server/plan-facts.ts:100`) passes `card.assignee` to the domain and drops `card.author`. The card build needs no further git call.
- **The presentation reads `assignedFrom`.** `presentAssignees` (`packages/board/src/app/lib/card-presentation.ts:580-596`) builds the label and the tooltip from `assignedFrom.source`. Story and ticket cards write `assigned` only (`story-card-facts.ts:171`, `ticket-card-facts.ts:133`).

## Design

### Approach

- **`[decision-author-fallback]` The card falls back to the declared author.** `planCardFacts` takes an optional `author` reading. Where no `Assignee:` names anyone and no `Started:` record exists, and `declaresSpelling(author, directory)` holds, the assignee is `resolvePerson(author, directory).handle` and `assignedFrom` is `{ source: 'authored' }`. An undeclared or empty author leaves `assignees` empty and `assignedFrom` `null`, because the author field is free text that can name a bot or a channel.
- **`[decision-approver-never]` The approver stays out.** The TSDoc of `planCardFacts` says the approver is never an assignee, and the plan keeps that. The author differs: the author wrote the plan and the approver reviewed it, so approval grants no ownership. `planOwner` keeps the approver for the Release row, which asks who must act on a delivery, not who owns the plan; the plan states that difference in both TSDoc blocks.
- **`[decision-source-authored]` `assignedFrom` gains `{ source: 'authored' }`.** The schema in `card-facts.ts` adds the literal, so a card tells a written assignment from a derived one. `presentAssignees` decides the tooltip text, in the board's presentation module over the domain's fact: `Authored by @<handle>`. The domain holds the source word and the board holds the sentence, as it does for `started`.
- **`[decision-no-new-read]` The board passes `card.author` through.** `planFactsOf` adds `author: card.author ?? ''` to the readings. `refs.planAuthors` already reads every plan's author in one walk over the plan directory, so the change adds no git call.
- **`[decision-shared-helper]` The author step shares one helper with `planOwner`.** A small domain function `declaredPerson(raw, directory)` in `packages/domain/src/rules/plan-owner.ts` returns the handle where the spelling is declared and `''` otherwise. `planOwner` and `planCardFacts` both call it, so the two rules cannot disagree on what counts as declared. The two rules keep their own order of sources, because their questions differ.

### Open Questions

- [ ] `[question-order]` Does the author rank above or below the `Started:` record? The plan ranks it below, because a `Started:` record names who took the work up and the author only who wrote it. Recommendation: below.
- [ ] `[question-mine-filter]` The board's *mine* filter reads `assignee`, `author` and `approver` through `ownership.ts:344`, so a card the author wrote already counts as mine. Does the new chip change any mine-filter result? Recommendation: no; the slice adds a test over one such card that holds the filter's answer.
- [ ] `[question-branch-only]` A plan that exists only on a branch takes the author of the commit that added it on that branch. The plan keeps that reading as is. Recommendation: confirm in the slice that a branch-only card shows the same chip.
- [ ] `[question-exhaustive-match]` The Notes say the schema change "breaks the presentation's exhaustive match until it follows". `presentAssignees` (`card-presentation.ts:589-590`) is a ternary chain with a bare-label fallback, so a missing `authored` arm compiles and shows `@handle` with no tooltip prefix. Does the one-branch decision rest on another reason, and does the `presentAssignees` test stay the only guard? Raised by five jurors.
- [ ] `[question-terminal-plans]` Measured on `main` in round 1: 71 terminal plans (50 Released, 15 Rejected, 6 Superseded) have no `Assignee:` and no `Started:` record, and each gains an author chip, nearly all `@jwloka`. Does the fallback apply to every phase, or only to non-terminal plans? Either answer needs a test.
- [ ] `[question-agent-identity]` Measured on `main` in round 1: 1051 of 1063 plan files were added under the git identity `Jan Wloka`, which agents also commit under, so `Authored by @jwloka` can name the operator whose identity an agent used. Does the plan accept that, or does it name a limit? The four motivating plans carry the commit author `Max Albrecht`.
- [ ] `[question-third-owner-rule]` `ownerOf` (`packages/board/src/app/lib/agent-rows/delivery-row-facts.ts:68-75`) takes the assignee, then the approver, then the author as written, with no `declaresSpelling` check. The plan names two rules and says the shared helper stops them disagreeing. Is `ownerOf` in scope, or does the plan say it stays out and why?
- [ ] `[question-branch-only-evidence]` All four plans in Motivation (#3994, #3939, #3935, #3943) exist only on their branches, so their author comes from the branch-only path (`board.ts:2971-2973`), and no listed test covers it. Does `[question-branch-only]` become a named test in the slice?
- [ ] `[question-chip-misread]` The avatar and the accessible name read the same for `assigned`, `started` and `authored`; only the tooltip differs (`Card.tsx:405-425`). Is the tooltip enough to mark the name as derived, or does the label carry the source?
- [ ] `[question-story-author-source]` Story cards mark their `author:` as `{ source: 'assigned' }` (`story-card-facts.ts:171`) and plan cards will mark theirs `authored`. The plan does not say why they differ; a story's `author:` is written text and a plan's author is git metadata.
- [ ] `[question-card-grammar-doc]` `docs/domain/card-grammar.md:43` says a plan's assignees come from its `Assignee:`. The "Docs to update" line omits it.
- [ ] `[question-test-claims]` The slice lists tests "that fail before the change", but the undeclared, empty, Assignee-wins, Started-wins, approver-alone, mine-filter and `planOwner` cases pass before it, so they are regression guards. `presentAssignees` is not exported, so its test goes through `presentCard`. Does the plan say which tests are which?
- [ ] `[question-citation-drift]` Two citations moved: `refs.planAuthors` is at `ports/refs.ts:781` (not `:767`) and `planFactsOf` at `plan-facts.ts:105` (not `:100`).

## Slices

### The card names its declared author

- `bug/a-plan-card-names-its-declared-author` — `planCardFacts` falls back to the declared author with `assignedFrom` `authored`; the schema, the presentation and `planFactsOf` follow; `planOwner` and the card share one declared-person helper <!-- builds: the `authored` source in `CardFacts.ownership.assignedFrom` (packages/domain/src/entities/card-facts.ts), the `author` reading and fallback in `planCardFacts` and the shared `declaredPerson` helper (packages/domain/src/rules/plan-card-facts.ts, plan-owner.ts), `author` passed in `planFactsOf` (packages/board/src/server/plan-facts.ts), the `authored` tooltip in `presentAssignees` (packages/board/src/app/lib/card-presentation.ts) --> <!-- tests: tests that fail before the change. packages/domain/test plan-card-facts.test.ts: a plan with no Assignee and no Started record whose author is declared yields that handle with `assignedFrom` `{ source: 'authored' }` (fails before: assignees empty); an undeclared author yields no assignee and `null`; an empty author yields none; an Assignee line wins over the author; a Started record wins over the author; an approver alone yields none. plan-owner.test.ts: `declaredPerson` returns the handle for a declared spelling and `''` otherwise, and `planOwner` answers as before. packages/board/test: `planFactsOf` over a card with `author` set carries the handle (fails before: the author is dropped); `presentAssignees` over `authored` reads `Authored by @<handle>`; one mine-filter case over an authored card keeps its answer --> → TBD

## Notes

Created on 2026-12-10 without an issue; the four plans named in Motivation are the evidence. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the schema literal, the rule and the presentation change together, and the schema change breaks the presentation's exhaustive match until it follows.

**Docs to update:** the TSDoc of `planCardFacts`, `planOwner` and the `assignedFrom` schema field.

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
