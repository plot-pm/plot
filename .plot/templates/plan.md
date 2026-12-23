<!-- Project-local plan template for the plot repo itself. Preferred over the
     shipped skills/plot/templates/plan.md by plot-plan-template.sh. This is a
     COMPLETE template (not merged with the shipped one) — keep the structural
     fields (Status, Changelog, Design, Branches, Notes) in sync with the
     shipped template when it changes; add plot-project-specific prompts here. -->

# <title>

> <one-line summary>

## Status

- **State:** Draft
- **Type:** feature | bug | docs | infra
- **Sprint:** <!-- optional, filled when plan is added to a sprint -->
- **Base:** <!-- optional, the branch every slice of this plan is cut from and its PRs target, without `origin/`. Leave it out for a plan whose slices start from the default branch. `ci.yml:5` runs pull-request CI only into `main` and `sprint/**`, so a slice PR into any other base gets no `validate` check. A base that is absent or does not read holds the slice as `base-unreadable`; edit or remove `Base:` to clear the hold -->
- **Issue:** <!-- optional, tracker issue(s) this plan answers (`#228`, or `#226, #228`) — the board removes an issue from its inbox once a plan names it here -->
- **Story:** <!-- optional, story slug this plan is part of (docs/stories/<slug>/) -->
- **Review:** <!-- pr | in-session | ballot — how is this plan reviewed & approved? -->
- **Impl:** <!-- own branches | same branch | other repo | none — where does implementation happen? -->
- **Rounds:** <!-- optional, how many rounds of interrogation this plan has had. Written by /challenge-the-plan, and by hand for an interrogation run without it — the board shows a rounds badge from this field. Absent means nobody has questioned the plan; `0` says it was questioned and nothing came of it, so leave the line out rather than writing zero -->
- **Shape:** <!-- optional, the feature shape in three parts: the letter (V, A, H, I or O; see the feature-shapes skill), the layer that holds the complexity, and who resolves it (a technology expert, a domain expert or user, or nobody special) — for example `A — data model and its technology; a technology expert`. Only the first word is read as the letter. Absent or left as this comment reads as no shape -->
- **Domain expert:** <!-- optional, required for an O plan under `Shape gates: all`: the person who knows the domain's rules and confirms the examples under `### Domain examples`. Absent, empty or left as this comment reads as unnamed -->
<!-- Transition records — the workflow commands write the approval record and one start record per started branch here; never write them by hand -->

## Changelog

<!-- Release note entry. Written during planning, refined during implementation.
     Skills are changeset-driven: if this change touches a skill, add a
     `.changeset/*.md` with a `bumps: skills:` block rather than editing SKILL.md
     version fields by hand. -->

- <user-facing change description>

<!-- Board impact: does this touch the plan format, the plan template, the helper
     scripts (skills/plot/scripts/), or the docs/plans layout? "none" is a valid
     answer. Considering board impact is part of the Definition of Done —
     see docs/definition-of-done.md. The board lives at packages/board
     (@plot-pm/board); rebuild its artifact (pnpm build:board) if the plan
     contract it consumes changes. -->

## Motivation

<!-- Why does this matter? What problem does it solve? -->

## Design

### Approach

<!-- How will this be implemented? Key architectural decisions.
     Monorepo layout: skills live at the repo root; the board is a package under
     packages/. A change to the plan format or helper scripts often has board
     implications — call them out here. Design decisions must pass the
     MANIFESTO.md 9-question checklist. -->

### Kept behaviour

<!-- The existing behaviour this plan touches and must keep: one list item per behaviour, naming the behaviour and where it lives (file and symbol, or command). Write `None: <reason>` only where the plan touches no existing behaviour, and `Not derived: <reason>` where the author could not derive the list. No parser reads this list and no gate refuses a plan without it; the panel's juror reads it. -->

### Domain examples

<!-- Required for an O plan, or a plan with an O slice letter, under `Shape gates: all`; remove the section otherwise. At least one Gherkin `Scenario:` line or one example table row, each from the domain expert. Only lines in this section count. -->

### Open Questions

<!-- A point that another place refers to gets a name with a short prefix for its kind (decision-, question-, risk-, bug-, task-), not a number. The name follows the marker, is unique within this plan, and stays fixed once another place cites it. -->

- [ ] `[question-…]` ...

## Slices

<!-- EVERY slice gets a `### <Name>` heading, including a plan with only one.
     The parser accepts an unnamed slice — a plan written before slices existed
     parses as one — but a nameless slice renders as an empty cell on the board,
     where the reader cannot tell "this slice has no name" from "this field is
     blank". A single slice still earns a name: it says what the slice is FOR,
     which is the one thing a branch list does not. /plot-approve refuses a
     plan that names a branch under no heading (`slice-unnamed`). Replace
     `<Name>` below. -->

<!-- Optional: define a tracer bullet (thin vertical slice) first. -->
<!-- See the tracer-bullets skill for guidance. -->
<!-- ### Tracer -->
<!-- - `feature/<slug>-tracer` — <thin slice description> -->
<!--   Layers: <layer> → <layer> → <layer> -->
<!--   Proves: <what this validates> -->
<!--   Status: Not started -->

<!-- When using ### Tracer, wrap remaining branches in ### Implementation: -->
<!-- ### Implementation -->

<!-- Slices: a slice holds exactly one branch and belongs to this plan. Give
     each branch its own `### ` subheading.
     Heading order is the order rule: a slice becomes eligible once every
     non-deferred branch in every slice ABOVE it has merged, so `### Tracer`
     proves the seam before `### Implementation` starts.
     A branch that waits on a branch outside that order, in this plan or in
     any other, names the prerequisite in a `waits:` annotation.
     With no subheading at all, the parser reads every branch as one unnamed
     slice, and all of them become eligible at once.
     The term `wave` names only the fleet's cohort, which spans plans.
     Check state with /plot-fleet.
     Annotations (deferred:/claimed:/moved:/waits:/builds:/agent:) must sit on
     the SAME line as the backticked branch name — a wrapped continuation line
     is not read. -->

<!-- Builds: name what a slice creates, so the next plan can find it before
     proposing it again. Write it as a `builds:` annotation on the branch line,
     beside deferred:/claimed:/waits: — for example a slice building a shared
     version helper annotates `builds: normalizeVersion, a shared helper`.
     Optional: a docs plan, a rejection or a measurement builds nothing
     nameable, and nothing nags. One deliverable per slice, because a plan
     builds several things and each slice builds one.
     Five plans in one week proposed something the estate already had; every
     one was found by a grep and none by an interrogation round. -->

<!-- Agent: name which KIND of agent a slice needs, and a dispatch selects that
     charter with no operator present. Write it as an `agent:` annotation on the
     branch line, beside deferred:/claimed:/waits:/builds: — a slice reviewed
     rather than implemented annotates `agent: reviewer`, and the name is the
     stem of a file in .plot/charters/.
     Optional, and the default is what every slice does today: a slice naming no
     kind launches on the repo's own `Worker command`, unchanged.
     A charter this clone does not hold is REPORTED, never refused — a plan
     written where `reviewer` is declared stays dispatchable where it is not. -->

<!-- Spike: mark the slice that proves the design by writing the word spike as an HTML comment on its branch line, beside deferred:/claimed:/waits:. Optional; a plan marking none has no spike. -->

### <Name>

- `feature/<slug>` — <description>

## Notes

<!-- Session log, decisions, links. Definition of Done: docs/definition-of-done.md -->
