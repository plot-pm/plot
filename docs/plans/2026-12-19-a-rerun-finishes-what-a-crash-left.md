# A rerun finishes what a crash left

> A release finish finishes its tracker step when it runs again after a crash — through `release-finish` (`plot-ask.mjs release-finish` and the board's Book as Released route), and through the passkey `release-approve` — and the docs say what a person's hold of a PR promises and how a person repairs a crashed sprint transition.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-path-and-the-bookings-hold
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 3
- **Issue:** #4303
- **Shape:** I — a small fix in one rerun path and one sentence of docs; the caller is a person who runs a command again
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4322 merged
- **Started:** 2026-12-23, Jan Wloka, `bug/a-rerun-finishes-what-a-crash-left`
- **Started:** 2026-12-24, Jan Wloka, `docs/the-docs-say-what-a-hold-promises`
- **Delivered:** 2026-12-25
- **Released:** 2026-12-28, v3.3.1

## Changelog

- A release finish tells the tracker when it runs again after a crash that came after its push: `release-finish` (`plot-ask.mjs release-finish` and the board's Book as Released route) and the passkey `release-approve` tell each plan whose `Released:` record names the version.
- The docs state what a person's hold of a PR promises: a hold stops every merge run that starts after it is written.
- The `/plot-sprint` docs say how a person repairs a crashed sprint transition: restore the sprint file with `git checkout -- <file>` and run the command again.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

The formal models of PR #4304 (`docs/domain/model/README.md`, findings 7-9; issue #4303) found two rerun gaps by reading. A `release-finish` that dies after its push does not tell the tracker when it runs again; this plan closes that gap. A sprint transition that dies after its write leaves no receipt and no link when it runs again; that repair stays with a person, because a rerun cannot tell its own earlier write from a hand edit of `State:`, which `plot-state-gate.sh` exists to refuse, and a receipt written on the file's reading alone would let a hand edit pass the gate. The models also found that a hold written while a merge run is between its read and its merge call does not stop that run, which no rule that reads a record and then calls the host can prevent; that race is out of scope here, and `adopt-formal-models` `[question-host-side-hold]` owns a hold that the host enforces. These were split out of `adopt-formal-models` on 2026-12-19 by jwloka (`[decision-split-crash-and-hold]`), because they do not touch the single-agent path. The plan is a Could item of the sprint `the-path-and-the-bookings-hold`.

## Design

### Approach

- **`[decision-rerun-continues]` A rerun that finds its booking made runs the later steps.** This is what the delivery does today (`packages/board/src/server/entry/deliver.ts:614`, the tracker call after a push with nothing to commit) and what the per-plan release arm does (`deliver.ts:1150`). `finishTail` (`entry/release-finish.ts`) reaches its tracker step on `already-released`, so every caller gets the fix: `finishReleaseVersion` (`plot-ask.mjs release-finish`, and `POST /api/release-finish` through `release-finish-route.ts:95`) and `finishRelease` (the passkey `release-approve`, `passkey.ts:454`).
- **`[decision-rerun-tells-every-time]` The rerun tells the tracker on every `already-released` branch, and keys on no record.** It tells each scope plan whose `Released:` record names the version, on all three branches (`packages/domain/src/workflows/release-finish.ts:260`, `:263`, `:265`), including a sprint held open by a Must plan. A plan released in an earlier version gets no call. The rerun does not read `.plot/state/release-finish/`: that record lives in one clone, and each later finish of the version replaces it, so it cannot tell a crash from a complete run. A second tell posts no duplicate: `plot-issue-status.sh` answers `already` for an issue in the target status (`rules/issue-status.ts:277`), and `plot-plan-state.sh` writes its comment under the marker `<!-- plot:plan-link -->` (`PLAN_STATE_MARKER`, `rules/plan-issue-comment.ts:9`), so `plot-host.sh issue-comment` edits Plot's one marked comment in place and posts no second one (`adapters/tracker/tracker-plan-state.ts:278`, `plot-host.sh:4401-4402`). The cost is one tracker pass per scope plan per rerun.
- **`[decision-sprint-repair-stays-with-a-person]` A crashed sprint transition stays a person's repair.** `plot-sprint-state.sh` and the sprint rules do not change: a rerun that asks for the state the file already reads still refuses `state-unchanged` (`packages/domain/src/transitions/sprint.ts:238`). A person restores the sprint file with `git checkout -- <file>` and runs the command again; `plot-sprint-state.sh` commits nothing, so the restore loses nothing, and the rerun writes the receipt and the link. This holds until a rerun can prove its own earlier write.
- **`[decision-hold-promise-in-words]` The docs state the hold's promise as the model shows it:** a hold stops every merge run that starts after it is written. `CLAUDE.md` already names the Bitbucket head limit beside the merge command.

### Kept behaviour

- `release-finish` answers `already-released` and books nothing twice — `packages/board/src/server/entry/release-finish.ts:461`.
- The outcome word stays `already-released` and the exit code stays 0 (`finishExitCode`, `entry/release-finish.ts:117`). A tracker failure prints a `tracker: failed` line and never changes the exit code (`entry/release-tracker.ts:50-52`).
- `ReleaseFinishOutcomeSchema` (`packages/domain/src/entities/release-finish-record.ts:54`) and the finish record `.plot/state/release-finish/v<version>.json` that `recordedOutcome` writes do not change. Their readers do not change: `packages/board/src/contract/schema.ts`, `packages/board/src/app/lib/release-finish.ts`, `packages/board/src/server/release-unbooked-reading.ts` (`lastFinishOf`), `packages/board/test/unit/release-finish-route.test.ts` and `skills/plot-release/SKILL.md`.
- `plot-deliver.mjs --release <version> <slug>` on a Released plan still reaches its tracker step (`entry/deliver.ts:1150`).
- One assertion changes: `packages/board/test/unit/release-finish-real-repo.test.ts:322` checks that a second run after a complete run makes no tracker call, and it changes to expect a second tell that the tracker answers `already`.
- The sprint state command refuses a transition the sprint rules do not allow, and refuses `state-unchanged` for the state the file already reads — `packages/domain/src/transitions/sprint.ts:236-240`, `skills/plot/scripts/plot-sprint-state.sh`.
- `plot-state-gate.sh` refuses a `State:` change with no receipt from the command that owns the write.

## Slices

### A rerun finishes what a crash left

- `bug/a-rerun-finishes-what-a-crash-left` — `finishTail` reaches its tracker step on every `already-released` branch and tells each scope plan whose `Released:` record names the version, for `release-finish` (`plot-ask.mjs release-finish`, `release-finish-route.ts:95`) and the passkey `release-approve` (`passkey.ts:454`) <!-- builds: the rerun path of packages/board/src/server/entry/release-finish.ts; the CrashRerun rows docs/domain/model/cfg.tsv:33-34; docs/domain/model/cites.tsv rows 42-43 moved to the new lines and row 50 to deliver.ts:1150 --> <!-- tests: release-finish-real-repo.test.ts — a rerun after a crash that came after the push (booking on origin, a dead-pid leftover worktree on plot/release-v1.2.3 built as the harness at :714-729 builds one, no finish record) makes one plot-plan-state.sh call per scope plan with --phase released and --version v1.2.3; the same with the sprint held open by a Must plan; a plan released in v1.2.2 gets no call; a tracker that fails on the rerun leaves exit 0, a tracker: failed line and the outcome already-released; :322 expects the second tell, answered already --> → #4414

### The docs say what a hold promises

- `docs/the-docs-say-what-a-hold-promises` — one sentence in `CLAUDE.md`'s paragraph "A person's hold of a PR": a hold stops every merge run that starts after it is written; `AGENTS.md` regenerated with `./scripts/check-agents-md.sh --write`; and `skills/plot-sprint/SKILL.md:502`, where it handles `state-unchanged`, names the repair of a crashed transition: restore the sprint file with `git checkout -- <file>` and run the command again <!-- tests: none; read in review --> → #4419


## Notes

- 2026-12-19: split from `adopt-formal-models` (PR #4304) after its first round with jwloka. Not in the 3.2.0 sprint.
- 2026-12-23: decided by jwloka: on every `already-released` branch the rerun tells the tracker about each scope plan whose `Released:` record names the version, and it does not key on the `.plot/state/release-finish/` record, because that record lives in one clone and each later finish replaces it. The status write answers `already`; the plan-state write answers `written` and edits the one comment marked `<!-- plot:plan-link -->` in place, so a second tell posts no duplicate. The sprint repair is restore-and-rerun (`git checkout -- <file>`), because the state gate names `plot-sprint-state.sh` and its rerun answers `state-unchanged`, which `skills/plot-sprint/SKILL.md:502` calls "Nothing to do".
- 2026-12-23: panel round 3 (estate, testability, user), unanimous amend; amendments applied.

## Open Points

- [x] `[question-sprint-same-state-rule]` `packages/domain/src/transitions/sprint.ts:236-240` refuses `state-unchanged` before `plot-sprint-state.sh` reaches its receipt and link, and Kept behaviour keeps the sprint refusals. Which rule changes: a same-state answer in the domain, or a check in the script that the receipt or link is missing? — *Domain; panel round 1, all five jurors* Answered 2026-12-21 by jwloka: no rule changes; the plan drops the sprint half, and `state-unchanged` stays (`[decision-sprint-repair-stays-with-a-person]`).
- [x] `[question-sprint-receipt-vs-hand-edit]` A receipt written because the file already reads the new state also covers a hand edit of `State:`, which `plot-state-gate.sh` exists to refuse. How does the rerun tell a crash after its own `mv` from a hand edit, or does the plan accept the weaker gate on purpose? — *Security; panel round 1, estate, contradiction, cost* Answered 2026-12-21 by jwloka: the plan writes no receipt on a rerun; a crashed sprint transition stays a person's repair until a rerun can prove its own earlier write, so `plot-state-gate.sh` keeps its strength.
- [x] `[question-release-finish-rerun-plans]` On `already-released` the booked list is empty (`entry/release-finish.ts:423`, `:461-464`), so `tellTrackerAbout` has no plans. Which plans does the rerun tell (for example the scope plans whose `Released:` record names this version), and what outcome word does the entry answer after the change? — *Technical; panel round 1, all jurors* Answered 2026-12-23 (panel round 3, all jurors): the scope plans whose `Released:` record names the version; the outcome stays `already-released`, and the entry prints the tracker lines and the `summary: issues` line (`[decision-rerun-tells-every-time]`).
- [x] `[question-release-finish-rerun-scope]` `already-released` also covers a sprint held open by an unfinished Must plan and plans in the sprint but not in the tag (`workflows/release-finish.ts:260-265`), where nothing crashed. Does the rerun run the tracker step there too, and at what tracker and host cost? — *Non-functional; panel round 1, contradiction, cost* Answered 2026-12-23 by jwloka: yes, on all three branches (`workflows/release-finish.ts:260`, `:263`, `:265`), with no prefilter on the finish record; the cost is one tracker pass per scope plan per rerun, and a rerun is a person's command.
- [x] `[question-tracker-double-tell]` A rerun cannot tell "tracker never told" from "tracker told, then crashed in the summary". Is `plot-plan-state.sh` idempotent for a plan already told? — *Technical; panel round 1, cost, deliverable* Answered 2026-12-23 (panel round 3): yes; `plot-issue-status.sh` answers `already`, and the marker `<!-- plot:plan-link -->` makes the comment write edit Plot's one comment in place (`[decision-rerun-tells-every-time]`).
- [x] `[question-rerun-failure-behaviour]` What does the `release-finish` rerun print and exit with when the tracker step fails again? — *Technical; panel round 1, all jurors* Answered 2026-12-23 (panel round 3, all jurors): a `tracker: failed` line per failed plan and the `summary: issues` line, outcome `already-released`, exit 0 (Kept behaviour).
- [x] `[question-rerun-tests]` Which test covers the fix (a `release-finish` run twice with a failure injected after the push)? — *Technical; panel round 1, deliverable, cost* Answered 2026-12-23 (panel round 3): slice 1's `tests:` annotation, in `release-finish-real-repo.test.ts`.
- [x] `[question-shell-line-ratchet]` `plot-sprint-state.sh` has 182 lines and `scripts/check-shell-lines.sh` refuses growth. Where do the removed lines come from, or does the logic move into the `plot-sprint-transition` bundle? — *Technical; panel round 1, contradiction, cost* Answered 2026-12-21 by jwloka: `plot-sprint-state.sh` does not change.
- [x] `[question-slice-one-split]` Slice 1 holds two independent builds (a TypeScript entry, and a domain rule plus shell) under one branch. Split into two slices, or state why one branch is right? — *Shape; panel round 1, shape juror* Answered 2026-12-21 by jwloka: slice 1 holds only the `release-finish` rerun.
- [x] `[question-docs-slice-target]` The docs slice names no file for "where the hold is described" or "beside the merge command". A `CLAUDE.md` edit also carries the generated `AGENTS.md`. Which files? — *Domain; panel round 1, estate, deliverable, shape juror* Answered 2026-12-23 (panel round 3): `CLAUDE.md`'s hold paragraph with the regenerated `AGENTS.md`, and `skills/plot-sprint/SKILL.md:502`; the Bitbucket half is dropped, because `CLAUDE.md` already states it.
- [x] `[question-formal-model-dependency]` `docs/domain/model/` and PR #4304 are absent on this base, and findings 8 and 9 are the only evidence. Does the plan declare the dependency or restate the findings, and does `adopt-formal-models` drop them? — *Estate; panel round 1, estate, contradiction, deliverable* Answered 2026-12-23 (panel round 3, all jurors): closed; `docs/domain/model/` is on main, the plan cites `README.md` findings 7-9, and `adopt-formal-models` hands the findings here (`[decision-split-crash-and-hold]`).
- [x] `[question-existing-per-plan-repair]` `plot-deliver.mjs --release <version> <slug>` already repairs the tracker step one plan at a time. Why is a second repair wanted? — *Estate; panel round 1, estate* Answered 2026-12-23 (panel round 3): the per-plan repair needs two calls per plan (a receipt, then `plot-deliver.mjs --release`, `deliver.ts:1150`), and the person must first find which plans the crash left; one rerun tells every plan of the version.
- [x] `[question-hold-race-scope]` The Motivation's third finding (a hold written between read and merge) maps to no slice. Is it stated as out of scope? — *Domain; panel round 1, deliverable, shape juror* Answered 2026-12-23 (panel round 3): out of scope, stated in Motivation; `adopt-formal-models` `[question-host-side-hold]` owns it.
- [x] `[question-sprint-repair-command]` No lens asked whether the sprint half needs a changed transition rule at all, or only a repair command for a crashed run. — *Trade-offs; panel round 1, moderator blind spot* Answered 2026-12-21 by jwloka: the sprint half needs no changed rule and gets no repair command; a person repairs a crashed sprint transition.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 3,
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
