# The README says why

> The README names Plot as a Claude Code plugin in its first sentence, and a short "Why Plot" section says which problems it removes before the reader meets the prerequisites.

## Status

- **State:** Released
- **Type:** docs
- **Review:** pr
- **Impl:** same branch
- **Approved:** 2026-12-22, Jan Wloka, plan-PR #4395 reviewed
- **Started:** 2026-12-22, Jan Wloka, `docs/the-readme-says-why`
- **Delivered:** 2026-12-22
- **Released:** 2026-12-23, v3.3.0

## Changelog

- The README opens with what Plot is (a Claude Code plugin) and a "Why Plot" section: the three problems it removes for one person and their coding agent.

<!-- Board impact: none. The change touches README.md only. -->

## Motivation

A reader of a project README asks three questions: what is it, what good is it to me, and what do I have to do to benefit. A reading of `README.md` on 2026-12-21 gave this result:

- **What is it:** answered by the tagline, but the reader learns that Plot runs in Claude Code only in the third paragraph.
- **What good is it:** weak. "Who Plot is for" gives two benefits, and both describe how Plot is built (the plan freezes at approval; there is nothing to migrate). No line names a problem the reader has. The board, which shows every plan's phase, first appears at line 181.
- **What do I do:** strong. The prerequisites table and the five-step path give a command, an expected result and a "when it differs" list for each step.

This plan changes the first two answers and leaves the third as it is.

## Design

### Approach

1. Change the tagline block so that its first sentence names the kind of thing: a Claude Code plugin.
2. Add a `## Why Plot` section after the tagline block and before `## Who Plot is for`. Each item names a problem, then what Plot does about it, with a fact or a link where one exists.
3. Keep `## Who Plot is for`, and remove from it the two benefit bullets that move into `## Why Plot`.
4. Check the result against the three questions: a reader who stops after `## Why Plot` can say what Plot is and what it does for them.

The draft text for steps 1 and 2 follows. Review it on this PR; the implementation commits the reviewed text.

> **Plot is a Claude Code plugin for planning work with a coding agent.** Plans are markdown files in your repository — written, reviewed and versioned like source code. They live on branches and merge through pull requests. No database, no sync API, no second place where the truth might be.
>
> ## Why Plot
>
> - **An agent does what you approved, and you can check it.** Without a record, an agent's work drifts from what you agreed, and nobody can say later what was agreed. Plot freezes the plan at approval. A delivery checks that every branch the plan names has merged, so the plan and the merged code can be compared months later.
> - **You see every piece of work and its state in one place.** With several branches and agents at once, it is hard to know what is in design, in progress or waiting for you. The board shows each plan in its phase — Discovery, Design, Development, Testing, Released — read from git, and lists the items that wait on you.
> - **You decide; the agent does the rest.** You approve a plan, merge, and approve a release. The agent writes the plan, opens the branches, records each state change and delivers. On 2026-12-21 one person and their agent took an existing project to a plan in Development in 7 min 21 s ([the measurement](docs/internal/path-measurements/2026-12-21.md)).
> - **You can stop at any time.** Every step is something you could do by hand: a claim is a `git push`, a status is a line in the plan file. Without Plot, your plans are still markdown and your claims are still branches.

### Kept behaviour

- The prerequisites table, the five-step path and the plan-PR route — `README.md`, `## Prerequisites` to `## The plan-PR route`. No text there changes.
- The README anchors other pages link to: `#prerequisites`, `#the-five-step-path`, `#the-plan-pr-route`, `#lifecycle`, `#other-ways-to-install` and the root `README.md#` links in `docs/guide.md` and `skills/plot-board/SKILL.md`. The new section adds an anchor and renames none.
- The mirror check for generated docs — `./scripts/check-agents-md.sh`; it does not read `README.md`, and the plan adds no file it reads.

### Open Questions

- [x] `[question-measurement-link]` The 17 min 39 s figure is from `docs/internal/path-measurements/2026-12-21-second.md`, and the five-step path cites 7 min 21 s and 8 min 3 s to step 5 from another file. Keep one figure for the README: the one the path section already cites, or this one. → 2026-12-22, jwloka: the README cites 7 min 21 s from `docs/internal/path-measurements/2026-12-21.md`, the figure the five-step path already cites.
- [x] `[question-board-claim]` Confirm that the board names the step that waits on a person for each phase before the README says so; where it does not, drop that clause. → 2026-12-22: the board's *Waiting on you* section lists unplanned tickets, PRs to mark ready and agents that wait on a person (`rules/waiting-tickets.ts`, `rules/pr-row.ts`, `workerStatus` in `tuple-row.ts`); it does not name a step for each phase. The README says "lists the items that wait on you".

## Slices

### Why section

- `docs/the-readme-says-why` — change the README's first sentence and add the `## Why Plot` section from the reviewed draft → #4395

## Notes

From the README review requested by jwloka on 2026-12-21.
