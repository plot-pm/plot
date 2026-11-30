# Panel: the-board-reads-an-operator-stop

Reconciliation: unanimous `amend` (estate, contradiction, deliverable, cost). siblings: 10 sprint members plus 5 desk-lifecycle plans read by the jurors; the sprint's later members went unread where a juror found no bearing.

## What the jurors looked at

All four read the plan and the cited code (`fleet.ts` `failed` arm, `ended-desks.ts`, `ended-desk.ts`, `restart-offer.ts`, `ending.ts`). None ran a test.

## Shared finding

Four jurors found the same three defects in the plan text:

1. The Changelog and slice line promise a restart action the board already offers. `restartOffered` answers true for `failed` (`restart-offer.ts:14`). The slice builds nothing there.
2. The `worker crashed` note prints on two surfaces: the branch row's `failed` arm (`fleet.ts:5552`), which reads no ending, and the Fleet row, which falls back to that note when `endedDeskPlacement` returns `''` (`working-agents.ts:210`). The plan names one surface and names no seam to pass the ending to the `failed` arm.
3. The `builds: stoppedNote` marker names a symbol that does not exist yet.

## Proposed answers to the Open Questions

The jurors agree on the second and third. They disagree on the first only.

- `question-which-layer`: the jurors disagree. Estate and contradiction want a new domain function beside `endedDeskPlacement`, so its `note: ''` contract stays. Deliverable and cost want the wording inside `endedDeskPlacement`. Both keep the wording in the domain and feed both surfaces. The plan must pick, and the choice decides whether the `note: ''` contract changes.
- `question-quiet-or-waiting`: all four keep `waiting-on-you`. `quiet` means the reaper acts on the next pass, which is false for a stopped desk that keeps its claim. Sibling `2026-10-27-no-controller-restarts-a-stopped-slice` holds that the person who stopped a slice decides next.
- `question-other-actors`: only `operator` writes `stopped` (`plot-dispatch.sh:1609`, `ending.ts`). Print the recorded actor, show `detail` only when non-empty, branch on no actor.

## Blind spot the lenses shared

All four read the code and the plan; none ran the board or tested a fleet stop. Whether `plot-fleetctl.sh --stop` writes the same ending as `plot-dispatch --stop` rests on one juror's reading of one script.

## Not acted on

No phase moved, nothing approved or rejected.
