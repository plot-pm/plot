# The delivery tab names the branch an agent works on

> The Delivery tab keeps the end of every branch name visible, and a slice row with a running worker sits under Being built with its agent and its branch.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3839, #3840
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Started:** 2026-12-02, Jan Wloka, `bug/a-running-slice-worker-is-being-built`
- **Started:** 2026-12-02, Jan Wloka, `bug/the-delivery-tab-keeps-a-branch-names-end`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- The Delivery tab elides a long branch or plan name in the middle and keeps its end, with the full name as the tooltip, so two agents on different slices of one plan no longer look alike. The Fleet section's Agent column has a fixed width and Acting on gets the space it gave up.
- A slice row whose worker runs sits under Work items › Being built, names its agent and shows its branch. A row whose agent cannot be read says `agent unread` rather than `no agent assigned`.

<!-- Board impact: yes. The Fleet and Work items tables change; the plan format does not. -->

## Motivation

Issues #3839 and #3840, both seen on 2026-12-02, verified on `origin/main`:

- **#3839: the end of a branch name is cut.** The Fleet row's grid is `minmax(0,1.2fr)_5rem_minmax(0,1.5fr)_…` (`packages/board/src/app/components/FleetAgentRow.tsx:63`): the Agent column gets 1.2 parts for an 8-character session id and Acting on gets 1.5 parts for a plan, a slice heading and a branch. Acting on and its branch line use `.delivery-truncate` (`:68-71`, `packages/board/src/app/styles/delivery.css:203`), which cuts at the end. `infra/base-without-probe` and `feature/start-refusal-exit` rendered as `infr… ithout-probe` and `feat… refusal-exit`. No middle-elide helper exists in `packages/`. The Work items table clips the branch chip at both ends with no ellipsis (`358 | ardize-por`).
- **#3840: the row and its placement disagree.** The row's note `worker running (pid 84283)` comes from the fleet row's own worker reading (`packages/board/src/server/fleet.ts:5539`). The placement counts agents through `agent.actsOn === item.id` (`packages/domain/src/rules/delivery-placement.ts:475-477`), and `actsOn` comes from the row's branch (`packages/board/src/app/lib/agent-rows/delivery-readings.ts:417-418`, `:432`). The measured row's branch chip was empty: a row with `branch === ''` enters no `itemOfBranch` entry, so the running agent's `actsOn` falls through to `branchItemId(agent.branch)`, an id no item holds. With no agent joined, a `building` item reads `live = 0`, goes to Queued (`delivery-placement.ts:386`) and shows `no agent assigned` (`packages/domain/src/rules/delivery-work-columns.ts:89`).
- **#3833 is a separate change.** Open PR #3833 (`bug/a-stopped-desk-is-not-a-free-agent`) changes `agentGroup`, where a stopped agent with no item goes (Fleet › Free versus Not placed). This plan changes how an item finds its running agent and which Work items group the item takes; it does not touch `agentGroup`.

## Design

### Approach

- **Elide in the middle, in the domain.** A domain function `elideMiddle(name, max)` keeps the prefix up to the first `/` where it fits and the end of the name, joined by `…`; the board renders its answer and sets the full name as `title`. The width budget per column is a constant beside the grid. The Fleet grid gives Agent a fixed `9rem` and Acting on `minmax(0,2fr)`; the Work items Item column gets a minimum width for the chip and the plan name.
- **A slice row keeps its branch.** The first task is to find why the measured slice row carried `branch: ''` while its worker ran (see `[question-empty-branch]`), and to make the row carry the slice branch. Then the existing join works unchanged.
- **The join also reads the desk.** Where a row has a worker reading but no branch, the item joins the agent whose desk the row's worker reading names, so a missing branch never hides a running agent again. The domain property for the join is tested directly.
- **Unread is not none.** `waitPills` answers `agent unread` where the registry or the join was not read, and `no agent assigned` only where both were read and hold no agent.

### Open Questions

- [ ] `[question-empty-branch]` Why did the `Konfiguration` slice row carry no branch? Recommended: reproduce from the reporting checkout's `/api/fleet` snapshot before writing the fix. The likeliest cause is a slice line the row builder does not read a branch from (a cross-repository prefix or a plan read from a planning clone, `feature/a-fleet-reads-plans-from-a-planning-clone`); the slice's test fixture must be that line.
- [ ] `[question-wait-for-3833]` Does the placement slice wait for #3833? Recommended: no `waits:`, since #3833 belongs to no plan; rebase on `origin/main` after #3833 merges, because both edit `delivery-placement.ts` and its test file.
- [ ] `[question-wrap-or-elide]` Wrap Acting on to a second line, or elide? Recommended: elide in the middle with the full name as the tooltip; a wrapped row changes every row's height in a table read at a glance.

## Slices

### Placement

- `bug/a-running-slice-worker-is-being-built` — a slice row keeps its branch, an item joins the agent its row's worker runs on, a building item with that agent sits under Being built, and an unread agent reads `agent unread` <!-- builds: the worker-to-item join of the delivery readings --> <!-- tests: tests that fail before the fix: the reported slice line with a running worker and one local commit places the item under Being built with its agent named and its branch set; a row with no branch and a running worker still joins the agent; an unread registry gives agent unread; a read registry with no agent gives no agent assigned --> → #3844

### Names

- `bug/the-delivery-tab-keeps-a-branch-names-end` — branch and plan names elide in the middle with the full name as tooltip; the Fleet grid gives Agent a fixed width and Acting on more room; the Work items chip has a minimum width <!-- builds: elideMiddle, a domain rule for a name that keeps its end --> <!-- tests: domain tests: infra/base-without-probe at 18 characters keeps infra/ and the end; a name that fits is unchanged; a name with no slash keeps its end; board unit tests: the Fleet row and the Work items chip render the elided name and set the full name as title --> → #3849

## Notes

Created on 2026-12-02 from the issue sweep of 2026-12-02, for the sprint plot-builds-axsy.
