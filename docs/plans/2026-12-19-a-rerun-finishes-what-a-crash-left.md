# A rerun finishes what a crash left

> `release-finish` finishes its tracker step when it runs again after a crash, and the docs say what a person's hold of a PR promises.

## Status

- **State:** Draft
- **Type:** bug
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Issue:** #4303
- **Shape:** I — a small fix in one rerun path and one sentence of docs; the caller is a person who runs a command again

## Changelog

- `release-finish` tells the tracker when it runs again after a crash that came after its push.
- The docs state what a person's hold of a PR promises: a hold stops every merge run that starts after it is written.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

The formal models of PR #4304 (`docs/domain/model/`, issue #4303) found two rerun gaps by reading. A `release-finish` that dies after its push does not tell the tracker when it runs again; this plan closes that gap. A sprint transition that dies after its write leaves no receipt and no link when it runs again; that repair stays with a person, because a rerun cannot tell its own earlier write from a hand edit of `State:`, which `plot-state-gate.sh` exists to refuse, and a receipt written on the file's reading alone would let a hand edit pass the gate. The models also found that a hold written while a merge run is between its read and its merge call does not stop that run, which no rule that reads a record and then calls the host can prevent. These were split out of `adopt-formal-models` on 2026-12-19 by jwloka, because they do not touch the single-agent path the 3.2.0 sprint serves.

## Design

### Approach

- **`[decision-rerun-continues]` A rerun that finds its booking made runs the later steps.** This is what the delivery does today (`packages/board/src/server/entry/deliver.ts:585`). `release-finish` reaches its tracker step on `already-released`.
- **`[decision-sprint-repair-stays-with-a-person]` A crashed sprint transition stays a person's repair.** `plot-sprint-state.sh` and the sprint rules do not change: a rerun that asks for the state the file already reads still refuses `state-unchanged` (`packages/domain/src/transitions/sprint.ts:238`), and a person writes the missing receipt and link. This holds until a rerun can prove its own earlier write.
- **`[decision-hold-promise-in-words]` The docs state the hold's promise as the model shows it:** a hold stops every merge run that starts after it is written. The Bitbucket head limit is named beside the merge command.

### Kept behaviour

- `release-finish` answers `already-released` and books nothing twice — `packages/board/src/server/entry/release-finish.ts:461`.
- The sprint state command refuses a transition the sprint rules do not allow, and refuses `state-unchanged` for the state the file already reads — `packages/domain/src/transitions/sprint.ts:236-240`, `skills/plot/scripts/plot-sprint-state.sh`.
- `plot-state-gate.sh` refuses a `State:` change with no receipt from the command that owns the write.

## Slices

### A rerun finishes what a crash left

- `bug/a-rerun-finishes-what-a-crash-left` — `release-finish` reaches its tracker step on `already-released` <!-- builds: the rerun path of packages/board/src/server/entry/release-finish.ts -->

### The docs say what a hold promises

- `docs/the-docs-say-what-a-hold-promises` — one sentence where the hold is described: a hold stops every merge run that starts after it; and the Bitbucket head limit named beside the merge command


## Notes

- 2026-12-19: split from `adopt-formal-models` (PR #4304) after its first round with jwloka. Not in the 3.2.0 sprint.

## Open Points

- [x] `[question-sprint-same-state-rule]` `packages/domain/src/transitions/sprint.ts:236-240` refuses `state-unchanged` before `plot-sprint-state.sh` reaches its receipt and link, and Kept behaviour keeps the sprint refusals. Which rule changes: a same-state answer in the domain, or a check in the script that the receipt or link is missing? — *Domain; panel round 1, all five jurors* Answered 2026-12-21 by jwloka: no rule changes; the plan drops the sprint half, and `state-unchanged` stays (`[decision-sprint-repair-stays-with-a-person]`).
- [x] `[question-sprint-receipt-vs-hand-edit]` A receipt written because the file already reads the new state also covers a hand edit of `State:`, which `plot-state-gate.sh` exists to refuse. How does the rerun tell a crash after its own `mv` from a hand edit, or does the plan accept the weaker gate on purpose? — *Security; panel round 1, estate, contradiction, cost* Answered 2026-12-21 by jwloka: the plan writes no receipt on a rerun; a crashed sprint transition stays a person's repair until a rerun can prove its own earlier write, so `plot-state-gate.sh` keeps its strength.
- [ ] `[question-release-finish-rerun-plans]` On `already-released` the booked list is empty (`entry/release-finish.ts:423`, `:461-464`), so `tellTrackerAbout` has no plans. Which plans does the rerun tell (for example the scope plans whose `Released:` record names this version), and what outcome word does the entry answer after the change? — *Technical; panel round 1, all jurors*
- [ ] `[question-release-finish-rerun-scope]` `already-released` also covers a sprint held open by an unfinished Must plan and plans in the sprint but not in the tag (`workflows/release-finish.ts:260-265`), where nothing crashed. Does the rerun run the tracker step there too, and at what tracker and host cost? — *Non-functional; panel round 1, contradiction, cost*
- [ ] `[question-tracker-double-tell]` A rerun cannot tell "tracker never told" from "tracker told, then crashed in the summary". Is `plot-plan-state.sh` idempotent for a plan already told? — *Technical; panel round 1, cost, deliverable*
- [ ] `[question-rerun-failure-behaviour]` What does the `release-finish` rerun print and exit with when the tracker step fails again? — *Technical; panel round 1, all jurors*
- [ ] `[question-rerun-tests]` Which test covers the fix (a `release-finish` run twice with a failure injected after the push)? — *Technical; panel round 1, deliverable, cost*
- [x] `[question-shell-line-ratchet]` `plot-sprint-state.sh` has 182 lines and `scripts/check-shell-lines.sh` refuses growth. Where do the removed lines come from, or does the logic move into the `plot-sprint-transition` bundle? — *Technical; panel round 1, contradiction, cost* Answered 2026-12-21 by jwloka: `plot-sprint-state.sh` does not change.
- [x] `[question-slice-one-split]` Slice 1 holds two independent builds (a TypeScript entry, and a domain rule plus shell) under one branch. Split into two slices, or state why one branch is right? — *Shape; panel round 1, shape juror* Answered 2026-12-21 by jwloka: slice 1 holds only the `release-finish` rerun.
- [ ] `[question-docs-slice-target]` The docs slice names no file for "where the hold is described" or "beside the merge command". A `CLAUDE.md` edit also carries the generated `AGENTS.md`. Which files? — *Domain; panel round 1, estate, deliverable, shape juror*
- [ ] `[question-formal-model-dependency]` `docs/domain/model/` and PR #4304 are absent on this base, and findings 8 and 9 are the only evidence. Does the plan declare the dependency or restate the findings, and does `adopt-formal-models` drop them? — *Estate; panel round 1, estate, contradiction, deliverable*
- [ ] `[question-existing-per-plan-repair]` `plot-deliver.mjs --release <version> <slug>` already repairs the tracker step one plan at a time. Why is a second repair wanted? — *Estate; panel round 1, estate*
- [ ] `[question-hold-race-scope]` The Motivation's third finding (a hold written between read and merge) maps to no slice. Is it stated as out of scope? — *Domain; panel round 1, deliverable, shape juror*
- [x] `[question-sprint-repair-command]` No lens asked whether the sprint half needs a changed transition rule at all, or only a repair command for a crashed run. — *Trade-offs; panel round 1, moderator blind spot* Answered 2026-12-21 by jwloka: the sprint half needs no changed rule and gets no repair command; a person repairs a crashed sprint transition.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "questionHistory": [],
  "deferredItems": [],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": true},
    "domain": true,
    "ux": false,
    "nonFunctional": {"security": true, "performance": false, "scalability": false},
    "tradeOffs": true
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
