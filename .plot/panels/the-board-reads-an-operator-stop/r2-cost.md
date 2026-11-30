# Round 2, cost lens

Position: amend

## Open point answered: question-fleetctl-stop-ending

`plot-fleetctl.sh --stop` writes no ending of its own. It stops every agent by calling `plot-dispatch.sh --stop` (`plot-fleetctl.sh:38`, orchestration comment `:70-77`; the `--restart --agents` path calls it at `:552`). The one writer is `plot-dispatch.sh:1609`: `{"reason":"stopped","actor":"operator","branch":...,"detail":"plot-dispatch --stop"}`. So a fleet stop and a single stop give the same record. A free agent with no branch is killed by `kill "$pid"` (`plot-fleetctl.sh:552`) and gets no ending, so it still reads as a crash. The plan does not name that case.

Two more facts from `plot-dispatch.sh:1609`: the write ends in `|| true`, so an unwritable desk leaves no record and the crash note stays. The write happens after `kill -TERM`, so a short window exists where the worker is `failed` and no ending exists yet. The fleet tick can read it in that window.

## Cost: per-tick reads (rubric 1, 2)

- The board already reads `.plot-worker.ending.json` twice per tick for every broken agent with a desk: `anyFreeWaitEnded` (`fleet.ts:8772`) and `withEndedDesks` (`ended-desks.ts:38`). Both also read `.plot-worker.exit`. A third reader on the `failed` arm adds a third read per failed desk per tick.
- The plan says "the record is available one layer up" (Approach). It is available only for agents in `isBrokenState`, joined by branch. The `failed` arm at `fleet.ts:5559` has `workerExit` and `localWorktree` (`fleet.ts:4791`, `:5562`) and no ending parameter. A signature change on that function touches every caller; `fleet.ts:8315` lists the fields the scan passes through it.
- Cheapest honest design: reuse the ending that `withEndedDesks` already parsed. Join it to the row once, after `placedRows`, not a new read in the row builder. The plan should say this. It states no cost at all and has no non-functional section (`performance: false` in its own metadata).
- Payload: the note is a string on a row that already carries a note, and `AgentEntry.ended` already carries one (`ended-desks.ts:51`). No new field is needed if the stop is worded in the domain and passed as the note. Say so; round 1's "new domain function" option would add a field to the board payload.

## Slice size (rubric 2)

One slice is right for one string and its test. It is too thin on what it must touch: the domain function, the join in `fleet.ts`, the Fleet row fallback (`working-agents.ts:210`, cited by round 1; I could not open that file in the board client path, so this is unverified here), and tests for both surfaces. Do not split. Do cut the restart claim (round 1 finding 1 is right: `restart-offer.ts:14`, `RESTARTABLE` includes `failed`).

## Round 1 claims checked (rubric 3)

- "Only `operator` writes `stopped`" holds for shell: only `plot-dispatch.sh:1609` writes it in the scripts. I did not search the TS writers; `trees-git.ts:28` and `desk-fs.ts:24` read the file. Not proven for all writers.
- "`waiting-on-you`" for a stopped desk: sibling plans `2026-08-27-a-stopped-worker-can-be-restarted.md` and `2026-10-27-no-controller-restarts-a-stopped-slice.md` exist in `docs/plans/` (not `active/`; the brief's `active/` path for the second one is wrong). Round 1 cites the second as holding that the stopper decides next; I did not re-verify that sentence.
- The tick comment at `plot-dispatch.sh:1606-1608` says a `stopped` ending answers `leave` in `endingAction`. That supports keeping the desk visible to a person. It does not say which board section.

## Answers from evidence (rubric 4)

- `question-fleetctl-stop-ending`: yes, same ending, through delegation. Free agents get none.
- `question-which-layer`: the cost lens picks reuse of `withEndedDesks`'s parsed ending, with the wording in the domain. That keeps one read per desk per tick.

## Omitted by the plan

- A test that the crash note remains where the write failed (`|| true`) or the ending is `absent` or unparseable (`readEnding` has an `absent` state, `ended-desks.ts:39`).
- A statement of the extra reads, or that there are none.
