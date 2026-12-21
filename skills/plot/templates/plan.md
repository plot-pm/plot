# <title>

> <one-line summary>

## Status

- **State:** Draft
- **Type:** feature | bug | docs | infra
- **Story:** <!-- optional, story slug (docs/stories/<slug>/) — the durable intent this plan serves -->
- **Sprint:** <!-- optional, filled when plan is added to a sprint — a time-boxed selection of planned work -->
- **Base:** <!-- optional, the branch every slice of this plan is cut from and its PRs target, without `origin/`. Leave it out for a plan whose slices start from the default branch. `ci.yml:5` runs pull-request CI only into `main` and `sprint/**`, so a slice PR into any other base gets no `validate` check. A base that is absent or does not read holds the slice as `base-unreadable`; edit or remove `Base:` to clear the hold -->
- **Issue:** <!-- optional, tracker issue(s) this plan answers (`#228`, or `#226, #228`) — the board removes an issue from its inbox once a plan names it here -->
- **Review:** <!-- pr | in-session | ballot — how is this plan reviewed & approved? -->
- **Impl:** <!-- own branches | same branch | other repo | none — where does implementation happen? -->
- **Rounds:** <!-- optional, how many rounds of interrogation this plan has had. Written by /challenge-the-plan, and by hand for an interrogation run without it — the board shows a rounds badge from this field. Absent means nobody has questioned the plan; `0` says it was questioned and nothing came of it, so leave the line out rather than writing zero -->
- **Shape:** <!-- optional, the feature shape in three parts: the letter (V, A, H, I or O; see the feature-shapes skill), the layer that holds the complexity, and who resolves it (a technology expert, a domain expert or user, or nobody special) — for example `A — data model and its technology; a technology expert`. Only the first word is read as the letter. Absent or left as this comment reads as no shape -->
<!-- Transition records — the workflow commands write the approval record and one start record per started branch here; never write them by hand -->

## Changelog

<!-- Release note entry. Written during planning, refined during implementation. -->

- <user-facing change description>

## Motivation

<!-- Why does this matter? What problem does it solve? -->

## Design

### Approach

<!-- How will this be implemented? Key architectural decisions. -->

### Kept behaviour

<!-- The existing behaviour this plan touches and must keep: one list item per behaviour, naming the behaviour and where it lives (file and symbol, or command). Write `None: <reason>` only where the plan touches no existing behaviour, and `Not derived: <reason>` where the author could not derive the list. No parser reads this list and no gate refuses a plan without it; the panel's juror reads it. -->

### Open Points

<!-- A point that another place refers to gets a name with a short prefix for its kind (decision-, question-, risk-, bug-, task-), not a number. The name follows the marker, is unique within this plan, and stays fixed once another place cites it. -->

- [ ] `[question-…]` ...

## Slices

<!-- EVERY slice gets a `### <Name>` heading, including a plan with only one.
     The heading text is the slice's name on the board and its PR title, so
     name what the slice is FOR, not its branch. /plot-approve refuses a plan
     that names a branch under no heading (`slice-unnamed`): a nameless slice
     renders as an empty cell on the board, and its PR takes its title from a
     commit subject. Replace `<Name>` below. -->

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
     Check state with /plot-pulse.
     Annotations (deferred:/claimed:/moved:/waits:/agent:) must sit on the SAME
     line as the backticked branch name — a wrapped continuation line is not
     read. -->

<!-- Agent: name which KIND of agent a slice needs, and a dispatch selects that
     charter with no operator present. Write it as an `agent:` annotation on the
     branch line — a slice reviewed rather than implemented annotates
     `agent: reviewer`, and the name is the stem of a file in .plot/charters/.
     Optional, and the default is what every slice does today: a slice naming no
     kind launches on the repo's own `Worker command`, unchanged.
     A charter this clone does not hold is REPORTED, never refused — a plan
     written where `reviewer` is declared stays dispatchable where it is not. -->

<!-- Done without a PR: in a repository that takes changes on the default branch
     directly, a slice ends as commits. Name them at the end of the branch line
     (`→ commit abc1234`, several as `→ commit abc1234, def5678`, another
     repository as `→ owner/repo@abc1234`) and the slice counts as done once
     every named commit is on the default branch. A PR slice keeps `→ #N`. A
     commit of another repository cannot be read from here, so that slice stays
     open until it is marked deferred. -->

<!-- A slice in another repository: `` - `<branch>` — <repo>: <description> →
     owner/repo#N ``. `<repo>` is free prose naming which repository the
     branch lives in; the backticked branch keeps the claim line readable
     regardless of repo, and `→ owner/repo#N` is what makes it checked against
     that repo's own PR rather than this one's. For Bitbucket, `owner` is the
     workspace: `` - `feature/x` — ewz-kus-portal (Bitbucket): the slice →
     ewz-kus-ws/ewz-kus-portal#42 ``. A foreign branch with no
     `→ owner/repo#N` reference is checked against this repository's host,
     the same as a same-repo branch; an arrow with no `#N` gives no
     reference. Add `→ owner/repo#N` as soon as the foreign PR opens.
     `owner/repo@branch` is not a form: `@` already means a commit (above). -->

<!-- Spike: mark the slice that proves the design by writing the word spike as an HTML comment on its branch line, beside deferred:/claimed:/waits:. Optional; a plan marking none has no spike. -->

### <Name>

- `feature/<slug>` — <description>

## Notes

<!-- Session log, decisions, links -->
