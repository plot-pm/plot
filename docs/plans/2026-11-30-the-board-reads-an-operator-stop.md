# The board reads an operator stop as a worker crash

> A desk whose ending record names `reason: stopped` shows as a stop by its actor, not as `worker crashed`.

## Status

- **State:** Draft
- **Type:** feature
- **Sprint:**
- **Issue:** #3725
- **Story:**
- **Review:** pr
- **Impl:** own branches

## Changelog

- The board words a desk that an operator stopped as `stopped by operator (plot-dispatch --stop)` and offers the restart action. The word "crashed" applies only where no ending record names a stop.

<!-- Board impact: changes the row note the board derives for a desk with an ending record. No change to the plan format, the template, or the helper scripts. -->

## Motivation

On 2026-11-23 at 18:44 `plot-dispatch --stop` sent SIGTERM to the worker on `bug/fleetctl-restart-reads-the-bundle-and-main-checkouts` (desk `desk-e8deb5aa`) during a fleet stop. The desk's `.plot-worker.ending.json` read `{"reason":"stopped","actor":"operator","detail":"plot-dispatch --stop"}`. The board showed `worker crashed — exited 143`. Exit 143 is SIGTERM. An operator reads a deliberate stop as a fault and looks for a cause that does not exist (issue #3725).

## Design

### Approach

The board derives the crash note from the process reading alone. In `packages/board/src/server/fleet.ts` (the `worker === 'failed'` arm, near line 5562) the note is `worker crashed — exited <code>` and nothing consults the desk's ending record. `withEndedDesks` (`packages/board/src/server/ended-desks.ts`) already reads `.plot-worker.ending.json` for broken agents and passes it to `endedDeskPlacement` (`packages/domain/src/rules/ended-desk.ts`), so the record is available one layer up.

Proposed direction, to confirm during Design or at approval:

- Move the choice of wording into the domain, where `endedDeskPlacement` already words ending records, so a unit test asserts it without rendering (CLAUDE.md: every rendered state is a domain property).
- An ending with `reason: stopped` words as `stopped by <actor> (<detail>)`. A `failed` worker with no ending record, or with an ending that names no stop, keeps the crash note.
- A desk with a `stopped` ending offers the restart action. `restart` refuses a live loop, a pull request in review, a `PLOT-BLOCKED` marker and an unattended caller, and it needs no change here; the slice checks that the placement does not hide the action.

### Open Questions

- [ ] `[question-which-layer]` Does the wording belong in `endedDeskPlacement`, or in the `failed` arm of the row note? The rule's `note` is `''` where a desk owes a person and has no ending to word, so the first option changes that contract.
- [ ] `[question-quiet-or-waiting]` Does a deliberate operator stop still owe the operator a look (section `waiting-on-you`), or does it belong in `quiet` with a restart action?
- [ ] `[question-other-actors]` Does the same wording hold for a `stopped` ending whose actor is not `operator`?

## Slices

### Stop wording

- `bug/the-board-reads-an-operator-stop` — a `stopped` ending words as a stop by its actor, shows the restart action, and a `failed` worker with no stop record keeps the crash note <!-- builds: stoppedNote, the ending-record wording for a desk an operator stopped -->

## Notes

- Source: issue #3725. Measured on one desk, 2026-11-23. Whether other desks with a `stopped` ending show the same note is not yet counted.
