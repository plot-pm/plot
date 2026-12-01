# The board reads an operator stop as a worker crash

> A desk whose ending record names `reason: stopped` shows as a stop by its actor, not as `worker crashed`.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3725
- **Story:**
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Approved:** 2026-12-01, jwloka, plan-PR #3795 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/the-board-reads-an-operator-stop`
- **Delivered:** 2026-12-01
- **Released:** 2026-12-01, v2.39.0

## Changelog

- The board words a desk that an operator stopped as `stopped by operator` and offers the restart action. The word "crashed" applies only where no ending record names a stop.

<!-- Board impact: changes the row note the board derives for a desk with an ending record. No change to the plan format, the template, or the helper scripts. -->

## Motivation

On 2026-11-23 at 18:44 `plot-dispatch --stop` sent SIGTERM to the worker on `bug/fleetctl-restart-reads-the-bundle-and-main-checkouts` (desk `desk-e8deb5aa`) during a fleet stop. The desk's `.plot-worker.ending.json` read `{"reason":"stopped","actor":"operator","detail":"plot-dispatch --stop"}`. The board showed `worker crashed — exited 143`. Exit 143 is SIGTERM. An operator reads a deliberate stop as a fault and looks for a cause that does not exist (issue #3725).

## Design

### Approach

The board derives the crash note from the process reading alone. In `packages/board/src/server/fleet.ts` (the `worker === 'failed'` arm, near line 5562) the note is `worker crashed — exited <code>` and nothing consults the desk's ending record. `withEndedDesks` (`packages/board/src/server/ended-desks.ts`) already reads `.plot-worker.ending.json` for broken agents and passes it to `endedDeskPlacement` (`packages/domain/src/rules/ended-desk.ts`), so the record is available one layer up.

Proposed direction, to confirm during Design or at approval:

- Move the choice of wording into the domain, where `endedDeskPlacement` already words ending records, so a unit test asserts it without rendering (CLAUDE.md: every rendered state is a domain property).
- An ending with `reason: stopped` words as `stopped by <actor> (<detail>)`. A `failed` worker with no ending record, or with an ending that names no stop, keeps the crash note.
- A desk with a `stopped` ending offers the restart action. `restart` refuses a live loop, a pull request in review, a `PLOT-BLOCKED` marker and an unattended caller, and it needs no change here; the slice checks that the placement does not hide the action.

### Open Questions

- [ ] `[question-which-layer]` Does the wording belong in `endedDeskPlacement`, or in the `failed` arm of the row note? The rule's `note` is `''` where a desk owes a person and has no ending to word, so the first option changes that contract.
- [ ] `[question-quiet-or-waiting]` Does a deliberate operator stop still owe the operator a look (section `waiting-on-you`), or does it belong in `quiet` with a restart action?
- [ ] `[question-other-actors]` Does the same wording hold for a `stopped` ending whose actor is not `operator`?

## Slices

### Stop wording

- `bug/the-board-reads-an-operator-stop` — a `stopped` ending words as a stop by its actor, shows the restart action, and a `failed` worker with no stop record keeps the crash note <!-- builds: stoppedNote, the ending-record wording for a desk an operator stopped --> → #3812

## Notes

- Source: issue #3725. Measured on one desk, 2026-11-23. Whether other desks with a `stopped` ending show the same note is not yet counted.

## Open Points

- [x] `[question-restart-claim]` The Changelog and the slice line say the board offers the restart action, and `restartOffered` already answers true for `failed` (`packages/domain/src/rules/restart-offer.ts:14`). Drop the claim or restate it as a test that the offer survives. — *Deliverable; all four lenses* *Kept as a test: `ended-desks.test.ts` asserts `restartOffered` answers true on the joined row of a `failed` desk with a `stopped` ending.*
- [x] `[question-two-surfaces]` The crash note prints on the branch row's `failed` arm (`fleet.ts:5552`) and on the Fleet row through its fallback (`working-agents.ts:210`). Which surfaces does the slice cover, and how does the ending reach the `failed` arm, which reads none? — *Technical; all four lenses* *Both. `endedDeskView` (`packages/board/src/server/ended-desks.ts`) reads each broken desk's ending once, rewrites a `failed` row's note, and sets `ended.note` for the Fleet row; `fleet.ts` emits both from that one call.*
- [x] `[question-builds-marker]` The `builds: stoppedNote` marker names a symbol that does not exist. Name the function and the file it joins. — *Deliverable* *The function is `endingStopNote` in `packages/domain/src/rules/ended-desk.ts`, exported through the domain index.*
- [x] `[question-fleetctl-stop-ending]` Does `plot-fleetctl.sh --stop` write the same `stopped` / `operator` ending as `plot-dispatch --stop`? — *Domain; answered round 2 from the scripts, not from a run: yes for a desk with a branch, because it calls `plot-dispatch.sh --stop` (`plot-dispatch.sh:1609`). A free agent with no branch gets a bare `kill` (`plot-fleetctl.sh:552`) and no ending, so it keeps the crash note; declare it out of scope or fix it.*
- [ ] `[question-fleet-stop-restarts]` `plot-fleetctl.sh --start` restarts exactly the branches `--stop` recorded (`plot-fleetctl.sh:1234`, `:1361`), so a fleet-stopped desk needs no person while a `plot-dispatch --stop` desk does, and the ending cannot tell them apart. Which case does the section (`waiting-on-you` versus `quiet`) serve? — *Domain; round 2, estate and contradiction*
- [x] `[question-detail-names-script]` `detail` is `plot-dispatch --stop`, a script name, so `stopped by operator (plot-dispatch --stop)` reads as a person's act on a desk the fleet stopped. Word the note from `reason` and `actor` alone, or keep `detail`? — *Deliverable; round 2, contradiction* *Worded from `reason` and `actor` alone: `stopped by operator`. A test pins that the note carries neither `detail` nor the exit code.*
- [x] `[question-ending-write-order]` The ending is written after `kill -TERM` and ends in `|| true` (`plot-dispatch.sh:1595`, `:1609`), so a board read can see `failed` with no ending. The crash note must stay for that case, and the slice needs a test for it. — *Technical; round 2, deliverable and cost* *Tested: a `failed` desk with exit 143 and no ending keeps `worker crashed — exited 143` byte-identical.*
- [x] `[question-ending-read-cost]` The board already reads the ending twice per tick per broken desk (`fleet.ts:8772`, `ended-desks.ts:38`). Join the record `withEndedDesks` parsed to the row and add no third read, or state the cost. — *Non-functional; round 2, cost* *No third read: `endedDeskView` replaces the `withEndedDesks` call and reads the ending once for both surfaces.*
- [x] `[question-slice-tests]` The slice names no test. Candidates: `packages/domain/test/ended-desk.test.ts` and `packages/board/test/unit/ended-desks.test.ts`. Name the cases: stopped ending, absent ending, unparseable ending, non-stop ending. — *Deliverable; round 2* *Stopped, absent, unparseable, `blocked` and `quiet` endings each have a case in `packages/domain/test/ended-desk.test.ts` and `packages/board/test/unit/ended-desks.test.ts`.*
- [x] `[question-crash-note-reach]` With an open PR a SIGTERM exit reads as the task state, and with no exit file as `ended` (`plot-worker-state.sh:1352-1363`). The note only shows for a desk with no PR and a non-zero exit. State that reach in Motivation. — *Domain; round 2, estate* *Stated in the PR: the fix reaches only a desk with no PR and a non-zero exit, the one case the crash note shows for.*

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 2,
  "questionHistory": [
    {"q": "Panel round (estate, contradiction, deliverable, cost): unanimous amend", "a": "see .plot/panels/the-board-reads-an-operator-stop/panel.md", "category": "technical"},
    {"q": "Panel round 2 (estate, contradiction, deliverable, cost): unanimous amend", "a": "see .plot/panels/the-board-reads-an-operator-stop/r2-panel.md", "category": "technical"}
  ],
  "deferredItems": [
    {"q": "Restart claim already built?", "category": "deliverable", "context": "Changelog"},
    {"q": "Which surfaces does the slice cover?", "category": "technical", "context": "Approach"}
  ],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": false},
    "domain": true,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": false, "scalability": false},
    "tradeOffs": false
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
