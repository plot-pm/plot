# Round 2 — deliverable lens

Position: amend

## Gates
- `scripts/check-plan-headings.sh` passes ("every unfinished plan names its section '## Slices'"). `scripts/check-plan-routes.sh` passes. The plan satisfies both; nothing to fix there.

## 4. Open question answerable now: question-fleetctl-stop-ending
- `plot-fleetctl.sh --stop` writes no ending itself. For each running desk with a branch it calls `plot-dispatch.sh --stop "$br"` (plot-fleetctl.sh:552), so the ending is the dispatch one.
- `plot-dispatch.sh:1609` writes `{"reason":"stopped","actor":"operator","branch":...,"detail":"plot-dispatch --stop"}` to `$wt/.plot-worker.ending.json`, after the `kill -TERM` (line 1595) succeeds. Comment at 1604-1608 says the supervisor tick reads it as `leave`.
- Gap the plan misses: a desk with NO branch is stopped by bare `kill "$pid"` (plot-fleetctl.sh:552, else-arm) and gets no ending, so it still reads `worker crashed — exited 143`. The slice cannot fix that by reading endings; state it as out of scope or fix the writer.
- Gap 2: the write at 1609 ends with `|| true` and follows the signal, so the worker's exit and the ending are not atomic. A board read between SIGTERM and the write sees `failed` with no ending. The slice test and Motivation should name this window (one scan later it self-heals).
- plot-worker-loop.sh writes no `.plot-worker.ending.json` (grep: 0 hits), so nothing overwrites the operator record.

## 2. Omissions the slice needs to ship
- The Changelog (line 18) says "offers the restart action". `restartOffered` already answers true for `failed` (restart-offer.ts:14, RESTARTABLE includes 'failed'). Round 1 is right; the Changelog then describes a change the slice does not build. Rewrite it to the wording change only.
- The Changelog quotes `stopped by operator (plot-dispatch --stop)`, but Design line 35 says `stopped by <actor> (<detail>)`. Pick the template; a test cannot assert both.
- The slice line (48) is one sentence with three claims and no named test. Checkable form: add to `packages/domain/test/ended-desk.test.ts` (exists) one case per claim: stopped ending -> note `stopped by operator (plot-dispatch --stop)`; `failed` with no ending -> `worker crashed — exited 143`; empty `detail` -> no parentheses. Add one case in `packages/board/test/unit/ended-desks.test.ts` (exists) for the `failed` arm receiving the ending.
- `<!-- builds: stoppedNote, ... -->` (line 48) names a symbol that exists nowhere. Round 1 flagged it; the fix is to name function + file, and the test file above.
- The note is built at fleet.ts:5562-5565 inside a function that takes `worker`, `workerExit`, `localWorktree` and no ending (fleet.ts:5552 `if (worker === 'failed')`). The plan must name the new parameter or the caller that reads the ending. That is a deliverable, not a detail: without it the slice has no shippable seam.
- Plan has `Rounds: 1`, `Issue: #3725`, and Board impact comment; format is complete. No `Sprint:` set although the sibling sprint docs/sprints/active/fleet-runs-safely-alone.md exists; not a gate failure.

## 3. Round-1 findings
- Right: restart claim, two surfaces, builds marker, quiet-vs-waiting.
- Incomplete: round 1 says "only `operator` writes stopped (plot-dispatch.sh:1609)". True for this writer, and the fleetctl path inherits it (above); but the no-branch `kill` path writes nothing, which round 1 did not see.
- The decision on `question-which-layer` is left open by round 1. Evidence: `ended-desk.test.ts` already tests the domain rule, so putting the wording in `endedDeskPlacement` gives a free test home, but its `note: ''` contract changes. Either is shippable once the plan names the test; I lean to a new function beside it, so the existing contract tests stay green.

## 1. Contradictions
- None beyond the Changelog/restart one and the template mismatch above.
