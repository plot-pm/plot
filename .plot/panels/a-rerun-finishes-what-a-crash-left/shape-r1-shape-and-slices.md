# Shape and slices, round 1

Findings:

1. Feature Overlap (check 1). Slice 1 changes two behaviours that already exist, and `### Kept behaviour` names neither as changed. (a) `packages/board/src/server/entry/release-finish.ts:461-464` returns `already-released` and cleans up before the push and the tracker call at :488. Reaching the tracker step on `already-released` replaces that return, while Kept behaviour (line 32) says it "answers `already-released`". The plan must say what the outcome is after the change: still `already-released` plus the tracker summary, or `booked`. (b) `packages/domain/src/transitions/sprint.ts:236-240` refuses `state-unchanged` ("already '<to>' — nothing to move") before the script reaches its awk write, receipt (`plot-sprint-state.sh:169`) and link (`:173-180`). The rerun fix reverses this refusal for the same-state case. Kept behaviour line 33 names the refusal of disallowed transitions in `sprint.ts` but not `state-unchanged`, and slice 1's build comment names only the shell, so the domain change is unscoped.

2. Behaviour-slicing symmetry (check 2). The plan names no failure for the rerun. What does the rerun do when the tracker call fails again? What does the sprint command do when the file reads the new state but the receipt write or link fails, or when the file reads Closed and the link is already gone? A success path with no failure path.

3. Obfuscated and scattered (checks 5 and 3). Slice 1 holds two independent builds under one heading and one branch: the release-finish rerun (TypeScript entry) and the sprint state rerun (domain rule plus shell). Neither depends on the other, and they share no seam. Split them into two slices, or state why one branch is right. Every scenario maps to a slice. The Motivation names a third finding (a hold written between read and merge) that maps to no slice. The docs slice covers it only as wording, and Motivation says no rule can prevent it. This is acceptable if it is stated as out of scope.

4. Feature Gap (check 4). No scenario is written for the rerun. The Slices carry no Given/When/Then that names the element of the increment before it (the first run's push, the first transition's write). A scenario must say "after a crash following the push".

5. Docs slice. It names no existing doc file path. The slice branch is `docs/the-docs-say-what-a-hold-promises`, but the plan does not say where "the hold is described" or where "the merge command" sits. Name the files.

Checks 6 and 7: not applicable. My Shape is I (little complexity in any layer, two small increments), so neither a groundwork slice nor a tracer slice is owed.

Position: amend
Shape: I
