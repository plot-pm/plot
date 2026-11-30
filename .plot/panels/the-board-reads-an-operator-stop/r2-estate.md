# Round 2, estate juror

Position: amend

## Open point `question-fleetctl-stop-ending`: answered
- `plot-fleetctl.sh --stop` writes no ending itself. It calls `plot-dispatch.sh --stop "$br"` per branch (plot-fleetctl.sh:1296-1305, comment "ONE RULE FOR STOPPING AN AGENT, and it is dispatch's"). `--restart --agents` does the same (plot-fleetctl.sh:553).
- `plot-dispatch.sh --stop` writes `{"reason":"stopped","actor":"operator","branch":...,"detail":"plot-dispatch --stop"}` at plot-dispatch.sh:1609, only in the `running*` arm (:1572-1610). A desk already `finished|waiting|stalled|failed|ended` gets no ending (:1612); `--stop` then prints "not running".
- Result: a fleet stop and a direct stop write the same bytes. The ending cannot say which one stopped the desk. Close the open point as "same ending".
- The Motivation desk (2026-11-23 18:44) was a fleet stop (the plan says so). The planned note `stopped by operator (plot-dispatch --stop)` names a command the operator did not type.

## Round 1 missed: the fleet stop already has a restart path
- `plot-fleetctl.sh --stop` records the branches it confirmed stopped (plot-fleetctl.sh:1335, :1361, `plot-restart-stopped-command.mjs --record`). `--start` restarts exactly those, through the restart controller, before dispatch (:1231-1234).
- Sibling `docs/plans/2026-10-27-no-controller-restarts-a-stopped-slice.md` (:23, :58-59) delivers this. It is not in `docs/plans/active/`; it sits in `docs/plans/`. Round 1 cited it only for "the person decides next".
- Effect on `question-quiet-or-waiting`: a fleet-stopped desk is restarted by the next `--start` with no person acting; a `plot-dispatch --stop` desk stays for the person. The two share one ending file, so `waiting-on-you` for both overstates the fleet case. The board cannot tell them apart unless it reads the record `--record` writes. The plan must pick: accept the overstatement, or read that record. Round 1's "all four keep waiting-on-you" did not check this.
- That sibling cites `plot-dispatch.sh:1882-1887` for the write; the file has it at :1609. The sibling's line numbers are stale.

## Round 1 claims verified
- `fleet.ts:5552-5563`: the `failed` arm reads `workerExit` and `localWorktree` only; no ending. Confirmed.
- `working-agents.ts` is at `packages/board/src/app/lib/agent-rows/working-agents.ts:210`: `agent.ended?.note ? ... : row ? noteWithoutPr(row.note, row.pr)`. A `stopped` ending gives `note: ''` (`endedDeskPlacement` returns `owed` at ended-desk.ts:105-106, as `freeWaitEnded` is false), so the Fleet row falls through to the crash note. Confirmed.
- `restartOffered` answers true for `failed` (restart-offer.ts:3). Confirmed.
- `withEndedDesks` (ended-desks.ts:41) runs only for `isBrokenState` agents: `stalled|failed|unknown` (schema.ts:4011). So the Fleet-row path never sees an ending for a desk the registry reads as `ended` or `none`.

## Round 1 wrong or incomplete
- "Only operator writes stopped": true for the shell. `ending.ts:119-134` also says `stopped` is a person's act; the domain type allows any actor. Print the actor, as round 1 said; fine.
- The shared defect list omits that the plan's own premise is shaky: the worker state turns `failed` only with a non-zero exit and no PR (plot-worker-state.sh:1352-1358). With a PR open, the same SIGTERM reads `finished`/task state, never `worker crashed`. State this limit in the slice: the stop note only matters for a desk with no PR.
- No exit file gives `ended`, not `failed` (plot-worker-state.sh:1363). A stop that leaves no exit file never reaches the crash arm.

## Estate check: does a stop-wording rule exist?
- No rule words a `stopped` ending. `grep "reason === 'stopped'"` over domain, board and fleet src finds none. `killedWorkerEnding` and `endingAction` (ending-action.ts:149) decide only the supervisor action. The plan's claim "no stop wording exists" holds.
- The one "stopped" string on the Fleet row is `'stopped — no ending was read, so why it stopped is unknown'` (working-agents.ts:210). A `stopped` ending beside it would read near-identical; the slice needs a test that the two stay distinct.

## Open questions answerable now
- `question-fleetctl-stop-ending`: same ending (above).
- `question-other-actors`: no code writes another actor for `stopped`; print the recorded actor.
- `question-quiet-or-waiting`: open; depends on whether the board reads the fleet-stop record (above).
