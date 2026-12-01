Position: amend

Lens: deliverable. The slice ships a row note. The changelog and slice line claim more than the one change builds, and the plan does not say how the ending reaches the note.

## Findings

1. The restart action already exists, so "offers the restart action" is not something this slice builds. `restartOffered` answers true for `stalled`, `failed`, `ended` and `none` (packages/domain/src/rules/restart-offer.ts:1-3). `fleetAgentItems` lists Restart on every broken agent row (packages/board/src/app/lib/agent-rows/delivery-view.ts:415-417). `POST /api/restart` is wired (packages/board/src/server/index.ts:355). A `failed` desk with a stop ending already gets Restart. The Changelog (plan line 17) and slice (line 47) claim a new offer. The real change is the wording only, plus a test that the placement does not hide Restart (plan line 35 says this). Reword both lines so the changelog says only what changes.

2. The Changelog literal does not match the Design wording. Line 17 says the note reads `stopped by operator (plot-dispatch --stop)`. Design line 34 says `stopped by <actor> (<detail>)`. The literal is the template with actor=operator and detail="plot-dispatch --stop", which is the measured record (plan line 23). State this in the changelog as a template, or the changelog promises an exact string for every actor.

3. The "crashed" claim is only true on one surface. The word "crashed" appears at packages/board/src/server/fleet.ts:5562-5563 (row note), and nowhere else in non-test code. A registry agent whose desk holds an ending already reads `agent.ended?.note` first (packages/board/src/app/lib/agent-rows/working-agents.ts:210-211), then falls back to the row note. `endedDeskPlacement` returns `note: ''` for a `stopped` ending (packages/domain/src/rules/ended-desk.ts:95,99), because only `permission-denied` and the free-wait case get words. So a `stopped` desk falls through to the fleet.ts row note, and that is where "worker crashed" comes from. "applies only where no ending record names a stop" (line 17) is true only if every surface that prints the note gets the fix. The plan names two surfaces (fleet.ts arm, `endedDeskPlacement`) and does not say which of them the slice changes.

4. The ending record does not reach the `worker === 'failed'` arm today. `withEndedDesks` reads `.plot-worker.ending.json` only for registry entries in a broken state (packages/board/src/server/ended-desks.ts:37-39). The fleet.ts arm has `workerExit` and `localWorktree`, and no ending. The plan says "the record is available one layer up" (line 29). It is available to the agent entry, not to the row-note function. The slice needs a named seam: either the row note reads `agent.ended.note` (and the fleet.ts arm stays unchanged), or the ending is plumbed into the arm. The slice line does not name which, and "builds: stoppedNote" (line 47) names a symbol that does not exist yet (grep finds none), so the build marker proves nothing.

5. The domain-rule claim holds. CLAUDE.md "Every rendered state is a domain property" requires the wording in the domain. A pure `stoppedNote(ending)` beside `endedDeskPlacement`, tested in packages/domain/test, is shippable as one slice. A browser test is optional.

## Open Questions, answered from the evidence

- `[question-which-layer]`: put it in `endedDeskPlacement`. The `note: ''` contract (ended-desk.ts:42) changes for exactly one case, and `working-agents.ts:210` already prefers `ended.note`. Update the TSDoc at ended-desk.ts:1-9 and :42. Leave the fleet.ts arm's crash note for a worker with no stop record.
- `[question-quiet-or-waiting]`: `waiting-on-you`. `endingAction` reads `leave` for `stopped` on purpose, "the person who stopped it decides" (docs/plans/2026-10-27-no-controller-restarts-a-stopped-slice.md, Motivation). `quiet` means "reaped on the next pass" (ended-desk.ts:116). Reaping a deliberately stopped desk would discard work an operator may resume. Keep it in waiting-on-you and word the note as an observation. The fleet.ts comment at :5538-5544 says notes state what was observed and never what to do, so "stopped by operator (...)" fits and "restart it" does not.
- `[question-other-actors]`: the ending schema allows actor `operator` for `stopped` and only that (packages/domain/src/entities/ending.ts:119-122, :186-187). `stopped` plus a non-operator actor is a malformed record. Word it with the actor and detail it holds, and keep the template. A `stopped` record with empty detail reads `stopped by <actor>`. Add a unit case for both.

## Must change before approval

- Delete "and offers the restart action" from the Changelog and the slice line, or replace it with the real claim: the stop ending does not remove Restart.
- Name the seam of finding 4, and remove the `builds:` marker or point it at the symbol the slice will add.
- Close the three Open Questions with the answers above. Draft to Approved needs them resolved.
- Add a test list to the slice: stop ending words as a stop, `failed` with no ending keeps the crash note, `failed` with a non-stop ending keeps the crash note, and the stopped desk still lists Restart.
