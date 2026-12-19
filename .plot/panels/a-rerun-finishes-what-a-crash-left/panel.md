# Panel, round 1

Reconciliation: unanimous, amend (estate, contradiction, deliverable, cost). The shape juror also read amend, letter I, matching the author's I.

## Shared findings

All five jurors name the same four gaps. The moderator checked each against the code.

1. **A same-state sprint rerun is refused before any write.** `packages/domain/src/transitions/sprint.ts:236-240` returns `state-unchanged` when the sprint already reads the target. The plan keeps the sprint refusals in Kept behaviour and also wants a receipt and link written on that path, and it names no rule that changes.
2. **A `release-finish` rerun has nothing to tell the tracker about.** `release-finish.ts:461-464` returns `already-released` before `tellTrackerAbout` (:488), and on a rerun the booked list is empty (:423). The plan names neither the plan list the tracker step receives nor the outcome word after the change. `already-released` also covers a sprint held by an unfinished Must, with no crash.
3. **A receipt written because the file already reads the new state also covers a hand edit.** That is the bypass `plot-state-gate.sh` refuses. The plan does not say how the rerun path tells a crash from a hand edit.
4. **Failure of the rerun itself is not named**, and slice 1 names no test.

## Smaller findings

- `docs/domain/model/` does not exist on this base. It lives on the unmerged `idea/adopt-formal-models`, so the docs slice has an undeclared dependency.
- The docs slice names no target file. A CLAUDE.md edit carries a generated `AGENTS.md`.
- `plot-sprint-state.sh` is 182 lines and `check-shell-lines.sh` ratchets growth.
- Slice 1 holds two independent builds (a TypeScript entry and a domain rule plus shell) under one branch.
- The Motivation's third finding (a hold written between read and merge) maps to no slice and is out of scope by its own text.
- `adopt-formal-models` must drop its findings 8 and 9 so the two plans do not both claim them.
- The per-plan repair `plot-deliver.mjs --release` already exists and the plan does not mention it.

## Shared blind spot

No lens asked whether the sprint half is needed at all. A rerun of the sprint state command after a crash may need only a repair command, not a changed transition rule.

Looked at: every juror read the plan and the cited code. None ran a command.
