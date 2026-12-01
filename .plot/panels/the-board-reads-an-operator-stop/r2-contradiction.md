# Round 2 verdict: contradiction lens

Position: amend

## Open point `question-fleetctl-stop-ending`: answered from code
- `plot-fleetctl.sh --stop` writes no ending itself. It calls `plot-dispatch.sh --stop "$br"` per branch (plot-fleetctl.sh:1324, comment at 1321 "ONE RULE FOR STOPPING AN AGENT, and it is dispatch's"). The agent-level stop at plot-fleetctl.sh:552 does the same for a branch, and runs a bare `kill "$pid"` for a free agent with no branch, which writes no ending at all.
- `plot-dispatch.sh --stop` writes `{"reason":"stopped","actor":"operator","branch":...,"detail":"plot-dispatch --stop"}` at plot-dispatch.sh:1609, and only on the success path after `kill -TERM` (1595), with `|| true` on the write.
- So a fleet stop and a person's `plot-dispatch --stop` write byte-identical records. The sibling plan states this already (2026-10-27-no-controller-restarts-a-stopped-slice.md:40).
- Round 1 and the plan's "One juror read it ... nobody ran it" is now settled by reading both scripts; close the open point.

## Contradiction the plan does not see
1. The motivating desk was stopped "during a fleet stop" (plan Motivation), but the sibling plan (Released, v2.29.1) makes `plot-fleetctl.sh --start` restart exactly the fleet-stopped branches (plot-fleetctl.sh:1234, 1335, 1361 `plot-restart-stopped-command.mjs`). The record cannot tell a fleet stop from a person's stop, so the new note `stopped by operator (plot-dispatch --stop)` is true for both but the plan's `waiting-on-you` answer (panel) says "the person who stopped it decides" while `--start` decides for the fleet-stopped ones. The plan must state which case the wording and section serve, or say the record is deliberately undifferentiated.
2. The plan's detail text `(plot-dispatch --stop)` names the script, not the actor; for a fleet stop the operator ran `plot-fleetctl.sh --stop`. The wording `stopped by operator (plot-dispatch --stop)` in the Changelog would read as a person's act on a desk the fleet stopped.
3. Round 1 says "only `operator` writes `stopped` (plot-dispatch.sh:1609, ending.ts)". Verified: ending.ts:119-134 and 186 say the same. The question-other-actors answer holds, but the entity docs bind `stopped` to "a person ... through `plot-dispatch.sh --stop`" (ending.ts:119), so a different actor is a schema change, not a display branch.
4. Sibling cites `plot-dispatch.sh:1882-1887` for the write; the line is now 1609. Cite the symbol, not the line, in this plan.

## Round 1 claims checked
- `worker crashed — exited <code>` at fleet.ts:5562-5563, `worker === 'failed'` arm at 5552-5564: true. The arm sets `group: 'waiting-on-you'` unconditionally, so `question-quiet-or-waiting` is already decided by the code's current placement; keeping it is the no-change answer.
- `restartOffered` true for `failed` (restart-offer.ts:14, RESTARTABLE list line 2): true, so the restart claim is already built.
- `endedDeskPlacement` (ended-desk.ts:93-115): returns `owed` with `note: ''` for every ending that is not `permission-denied` or `free-wait-ended`; a `stopped` ending hits `if (!freeWaitEnded) return owed` at line 98. So the plan's "rule's `note` is `''` where a desk owes a person and has no ending to word" is correct, and adding a `stopped` branch is the same pattern as the `permission-denied` branch at 95-97. This favours the "inside `endedDeskPlacement`" side of round 1's split, but `endedDeskPlacement` only serves the registry Fleet row (ended-desks.ts:38-43), not the branch row.

## Vocabulary / layering
- The plan's Design says "worker crashed" while the domain names the actor Agent and the process Worker; "worker crashed" is a process word and correct here. No new `Wave` use. No conflict.
- The plan puts wording in the domain (layering rule, "every rendered state is a domain property"): consistent. fleet.ts is the board server, so the `failed` arm decides wording in a controller-side file; the move into the domain is required by CLAUDE.md, not optional ("Proposed direction, to confirm").

## Omission
- The plan is in no sprint (Sprint: empty; grep of docs/sprints/active/*.md finds no mention), so the sprint sibling check cannot gate it.
- Free agents killed at plot-fleetctl.sh:552 (`kill "$pid"`) leave no `stopped` record; the slice would still show `crashed` there. State it as out of scope.
