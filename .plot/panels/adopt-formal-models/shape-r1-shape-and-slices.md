# Shape and slices, round 1

Position: amend
Shape: I

Checks 6 and 7 do not apply (commitment is I, not V or A).

## Findings

1. Waits target unverifiable (blind copy lines 45, 84). Slice 4 carries `<!-- waits: docs/the-30-minute-path-is-measured -->`. The decision at line 45 names `infra/the-30-minute-path-is-tested` as the path test and "the 3.2.0 sprint" as the measurement. The two names differ, and neither resolves to a plan or branch in this checkout (`find docs -name "*30-minute*"` finds nothing; `grep` over `docs/plans` finds only this plan). A `waits:` that names no landable branch either blocks the slice forever or reads as satisfied. The plan should name one branch that exists, or say which merge satisfies it.

2. Second plan not in the repo (line 46). `a-rerun-finishes-what-a-crash-left` has no file under `docs/plans/` here. The crash and hold findings (lines 34, 35) therefore map to no slice and no live plan. This is a deliberate split, not a Scattered Slice, but the handoff is unchecked.

3. Slice-order question is open and affects slices (line 62). Heading order makes slices 1 to 4 serial. Only slice 3 (the audit) depends on slices 1 and 2. Slice 4 depends on the sprint measurement, not on slices 1 to 3. Serial order lets the waits on slice 4 hold nothing else, but slice 4 gains nothing from sitting last except the waits.

4. Overlap, checked against code: no conflict found.
   - `refs-remote-git.ts:65-90`: `claimBranch` builds a child commit of `baseSha` and pushes it. A branch that exists at `baseSha` makes the child a fast-forward, so the answer is `won`. Slice 4 changes exactly this case. Kept line 55 names only "a second claim over a claim", a different case. No overlap.
   - `skills/plot-implement/SKILL.md:152-165` holds the `git push -u` claim the plan replaces. The Kept list does not claim it.
   - `needs-design.ts:482` and `deliver.ts:552`, `:1023` call `commitAndPush` as described. Kept lines 50 to 52 match.
   - No `Not derived:` line exists in the plan.

5. Symmetry: each slice names its failure and its output. Slice 1 refuses, slice 2 refuses or keeps, slice 3 fails on a fixture caller, slice 4 loses the second claim. No gap found.

6. Scattered: the six Changelog and Motivation items map to slices 1, 2 and 4; the model-update decision (line 44) is cross-cutting by design. Slice 3 has no Changelog line, which is acceptable for a gate and a CLAUDE.md rule.

7. Feature Gap and Obfuscated Slices: none found. Slices 1 and 2 share a rule but build different files (`deliver.ts`, `needs-design.ts`), and the builds annotations differ.

8. Callers of `commitAndPush` (approve, deliver, needs-design, record-pr, release-finish, story-status-move, supersession) number 7 in `packages/board/src/server/entry/`. Slice 3 audits all of them. Fixing none is stated, so the scope is bounded.
