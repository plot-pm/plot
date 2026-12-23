Position: amend

Lens: DELIVERABLE. Findings cite docs/plans/active/adopt-formal-models.md (PLAN) unless stated.

(a) Slice that names nothing that ships
- None found. All four slices name an artifact: deliver.ts re-check (PLAN:73), needs-design.ts re-decision (PLAN:77), CLAUDE.md rule + gate (PLAN:81), SKILL.md claim block (PLAN:85).

(b) Changelog versus slices
- Slice "The other bookings are read" (PLAN:79-81) has no Changelog line. It ships a CLAUDE.md rule and a contract-test gate (PLAN:43, 81). Add a line, for example: "A contract test fails when a command that books onto the default branch (`commitAndPush` caller) has no stale-checkout scenario test and no owning ticket."
- Every other Changelog line has a slice: PLAN:18 -> slice 1, PLAN:19 -> slice 2, PLAN:20 -> slice 4.
- Slice 4 also promises `Refs.claimBranch` answers `lost` for a branch that exists (PLAN:85, 46). The Changelog line (PLAN:20) does not mention it. The 3 lines at PLAN:18-20 omit the code change.
- Slices 1 and 2 add contract tests and update the model rows (PLAN:44-45). Slices 1, 2 and 4 name no `<!-- tests: -->` marker. Only slice 3 has one (PLAN:81).

(c) Slices that cannot be verified as done
- Slice 4: the `waits: docs/the-30-minute-path-is-measured` target is not a plan file. `grep -rl` over docs/ finds the name only in this plan. The slice has no way to become eligible, and no test marker. Check: a contract test that runs the new claim twice on one branch and asserts the second returns `lost` (the claim-push.sh lines 5-6 scenario). Name a real `waits:` target (the plan or sprint that carries the 2026-12-21 measurement), or drop the wait and sequence it in the sprint.
- Slice 4: `refs-remote-git.ts:65` `claimBranch` already returns `lost` for any branch whose ls-remote is non-empty. PLAN:34 and 85 say it answers `won` over a branch with no commit of its own, and `lost` only after the change. In the code, `lost` follows a failed push. The slice's "answers lost for a branch that exists" has no stated test. Name one: a unit test of `claimBranch` against a bare remote that holds a branch with no own commit.
- Slice 3: the `<!-- tests: -->` marker is good (fails first on a fixture caller). The "caller table in this plan's Notes" has no place: Notes (PLAN:87-91) holds no table. The marker promises an artifact that is absent. Either add the table to Notes when the slice runs, or point the marker at the gate's list file.
- Slice 3: `commitAndPush` has 8 files in packages/*/src (ladder, deliver, release-finish, needs-design, story-status-move, approve, supersession, record-pr). Slices 1 and 2 fix two of them. "Fixes none: each caller becomes a ticket" depends on a ticket-tracker action with no checkable output. Check: the gate list names each caller with a scenario test path or a ticket id, and the gate fails otherwise. This is verifiable and already stated at PLAN:43.

(d) Promised but not delivered
- PLAN:47 promises that the crash rerun and the hold docs move to the Draft plan `a-rerun-finishes-what-a-crash-left`. That plan file does not exist (no match in docs/plans/ or docs/plans/active/). Until it exists, the two by-reading findings (PLAN:35) and the hold limit (PLAN:36) have no owner. Create it, or state the ticket.
- PLAN:42 and 90: the model folder (the plan PR's own deliverable) is a Notes and Approach item and not a slice. That is acceptable (it merges with the plan PR), but PLAN:3 says "land with this plan" and the Changelog has no line for it. Add a line, or state in Notes that the model folder has no changelog entry.
- PLAN:45: "a slice that changes a modelled protocol updates the model" (model rows, cites.tsv, cite.sh). No slice marker names the model files. Slices 1 and 2 `builds:` do not mention `docs/domain/model/`. Add them to the `builds:` markers.
- Open question [question-cite-gate] (PLAN:64): if cite.sh becomes a gate, no slice delivers it. State it as in or out of scope.
- Independent merge: slices 1, 2 and 3 can each merge and test alone. Slice 3's gate needs slices 1 and 2 merged first, or must list their callers as "ticket owns the fix". [question-slice-order] (PLAN:63) is still open and settles this. Slice 4 can merge alone only after the waits target is fixed.

Summary of amendments: add a Changelog line for slice 3, fix or name the slice 4 `waits:` target, create or name the split plan, and add the model files to the `builds:` markers of slices 1 and 2.
