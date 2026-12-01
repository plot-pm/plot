# Panel round 2: the-board-reads-an-operator-stop

Reconciliation: unanimous `amend` (estate, contradiction, deliverable, cost). Every verdict passed `plot-panel.mjs check`. Prefix `r2-`; round 1 is `panel.md`.

## What the jurors looked at

All four read the plan, `plot-fleetctl.sh`, `plot-dispatch.sh`, `fleet.ts`, `ended-desk.ts`, `ended-desks.ts` and `restart-offer.ts`. The deliverable juror also ran `check-plan-headings.sh` and `check-plan-routes.sh`; both pass. Nobody ran a fleet stop or the board.

## Shared finding: `question-fleetctl-stop-ending` answered by reading

`plot-fleetctl.sh --stop` writes no ending. For a desk with a branch it calls `plot-dispatch.sh --stop`, which writes `{"reason":"stopped","actor":"operator","detail":"plot-dispatch --stop"}` at `plot-dispatch.sh:1609`. A fleet stop and a direct stop leave the same bytes. A free agent with no branch gets a bare `kill "$pid"` (`plot-fleetctl.sh:552`) and no ending, so it keeps the crash note.

## New findings round 1 missed

1. **Fleet-stopped desks restart on `--start`.** `plot-fleetctl.sh --stop` records the branches it stopped and `--start` restarts exactly those (`plot-fleetctl.sh:1234`, `:1361`; sibling `2026-10-27-no-controller-restarts-a-stopped-slice`). Round 1 kept `waiting-on-you` because the person who stopped a slice decides next. That holds for `plot-dispatch --stop` and not for a fleet stop. The record cannot tell the two apart.
2. **`detail` names a script, not a person.** `stopped by operator (plot-dispatch --stop)` reads as a person's act on a desk the fleet stopped, which is the 2026-11-23 desk.
3. **The write follows the signal and ends in `|| true`** (`plot-dispatch.sh:1595`, `:1609`). A board read between the two sees `failed` with no ending, and an unwritable desk leaves none. The crash note must stay for both.
4. **The crash note fires less often than the plan assumes.** With an open PR a SIGTERM exit reads as the task state, and with no exit file as `ended` (`plot-worker-state.sh:1352-1363`). The slice matters for a desk with no PR and a non-zero exit code.
5. **Read cost.** The board already reads `.plot-worker.ending.json` twice per tick for each broken agent with a desk (`fleet.ts:8772`, `ended-desks.ts:38`). A third read in the `failed` arm adds a third per failed desk per tick. Joining the ending `withEndedDesks` already parsed costs none.
6. **A second actor is a schema change**, not a display branch (`ending.ts:119-134`).
7. **The slice names no test.** Existing files: `packages/domain/test/ended-desk.test.ts`, `packages/board/test/unit/ended-desks.test.ts`.

## Where the jurors differ

Only on `question-quiet-or-waiting`, and only in weight: estate and contradiction flag the fleet-stop case; deliverable and cost do not address it. No juror proposes `quiet`.

## Blind spot the lenses shared

All four answered the `plot-fleetctl.sh --stop` question from the scripts. Nobody ran a stop and read the desk's file. One juror could not open `working-agents.ts` and left `:210` unchecked.

## Not acted on

No phase moved, nothing approved or rejected.
