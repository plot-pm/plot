# Factory-fit juror: handoffs

Position: amend

## 1. Problem and claims on current main

Read at `643749fdd` in the `panel-handoffs` worktree.

Gap 1 holds. `decodeRunLogLine` returns `null` for an empty plan at `packages/domain/src/adapters/run-log/run-log-file.ts:87` (the plan cites it correctly). Five writers set `plan: ''`: `packages/fleet/src/shared/auto-review.ts:364`, `auto-fixer.ts:279`, `auto-merge.ts:119` and `:152`, `auto-ticket.ts:279`. Every `review-start`, `fixer-*`, `merge`, `merge-hold` and `ticket-*` line is written and never read back. The only readers are fleetd's own, at `packages/fleet/src/server/entry/registryd-main.ts:1476` and `:1497`.

Gaps 2 and 3 hold. `notifyIdleSlices` writes `at: item.episodeStart` and `plan: (await planOf(item.branch)) || item.branch` (`registryd-main.ts:2359-2368`), and the comment above the fallback names the decoder as its cause. `UNMOVED_EPISODE_START` is `1970-01-01T00:00:00.000Z` (`packages/domain/src/rules/slice-idle.ts:65`), so the 19 lines in 1970 follow from code.

Gap 4 holds. `packages/domain/src/workflows/merge.ts` names the run log zero times.

The "nobody" state is real and fleetd already computes half of it. `conflictArm` returns `hold('conflict-attempts-spent')` at `packages/domain/src/rules/slice-pr-next.ts:439`, and `ciRedArm` returns `hold('ci-red-attempts-spent')` at `:373`. Neither hold leads anywhere: unlike `highArm`, which sends spent fixer attempts to a ticket (`:310-336`), a spent conflict budget is a terminal hold that no actor moves. That is the plan's 24-minute conflict case in the type system.

The two adopting-repo measurements (12 `unaskable` notifications and a 4 d 8 h stall; a fixer start refused twice with "no gate bundle") cannot be checked from this repository. A search of the issue tracker finds no issue for either. Both are fleet defects in their own right, and the plan uses them only as motivation for a view.

## 2. Does the plan solve it, and is each slice landable alone

For the stated problem, "the board cannot show how a slice got here or that no actor will move it", yes. Each slice is landable alone and each has an obvious failing-first test: `whoseTurn` over fixture readings, a decoder test for a line with an empty plan, a `notifiedSentAt` test over a suffixed outcome, `sliceSteps` and `handoffsOf` over fixture lines.

For the factory's problem, "a slice stalls and nothing acts", no. The plan's own wording is "The chip decides nothing. It moves no row and starts nothing", and `[question-nobody-places]` proposes the chip only. A stall that a person must notice on a board is still a stall; the plan makes it visible and leaves it in place.

The tracer cannot answer `nobody` for a PR row honestly until `[question-next-step-read]` is settled: without fleetd's next step, "spent" reads from `fixer-attempts` only, so a refused start that is not an attempt (the "no gate bundle" case) reads as fleetd's turn, not `nobody`. The question is a precondition of slice 1, not a detail inside it.

`feature/handoffs-run-log-reads-back` changes fleetd behaviour: once `review-start`, `fixer-start` and `ticket-*` lines decode, `episodeStartMs` (`slice-idle.ts:94`) counts them as `moved`, idle notifications drop, and every stalled slice notifies once more on upgrade. `[question-idle-clock]` must be answered before that slice starts.

## 3. Cost, displacement, smallest valuable version

Six slices, of which three (strip, table, lanes) are board drawing. The active sprint `2026-W50-plot-proves-axsy-unattended` has one Must, the second person's Bitbucket run, and six Should items, all bug fixes; this plan is in neither and would compete for the same fleet and review capacity in the week that proves the factory.

The smallest version that delivers factory value is two slices: the run-log slice (gaps 1 and 3) and the run-log times slice (gaps 2 and 4). Both repair records fleetd itself writes and could read; both are small; both make every later view and every later fleetd rule true. Of the view, the turn chip is the one part worth building soon, provided fleetd computes the turn. The strip, the table and the lanes are a person's comfort while watching a run and can wait until after W50 without loss.

## 4. Fit with the unattended factory

Parts that move toward the factory: the decoder fix makes fleetd's own record complete; the send time lets fleetd dedupe and rate-limit notifications against a real clock instead of an episode key; a `merge` line for a merge by hand records where the factory was bypassed, which is the metric the W50 Must measures ("no person writing the brief, reviewing or merging"); `whoseTurn` as a domain property is a value fleetd can consume.

Parts that only describe a person's watching: the strip letters, the Handoffs table and the lanes. They answer "what happened" for a person reading after the fact. The factory has no consumer for them.

`nobody` should be a state the fleet acts on, not only a chip. A reading of `nobody` means the factory has a slice with no next actor, which is by definition a defect in the factory's arms. The factory version is: fleetd computes `whoseTurn` from its own `slicePrNext` answer and publishes it on the snapshot (option one of `[question-next-step-read]`, which the plan already prefers for keeping one decision in one process); a `nobody` reading places the row under You › Blocks delivery (`[question-nobody-places]` answered yes); and fleetd escalates it once through the existing escalation path, the same way `highArm` sends spent attempts to a ticket. The longer fix is to give `conflict-attempts-spent` and `ci-red-attempts-spent` a ticket arm, so that `nobody` shrinks over time instead of being displayed.

`[question-fleetd-stopped]` should answer `nobody`: with fleetd stopped, no actor moves the slice, and a chip that keeps saying `fleetd` describes an actor that is not there.

## 5. What must change before approval

Answer `[question-next-step-read]` with "fleetd publishes its next step and the turn", and make that the tracer, so the board does not compute a second decision that can disagree with fleetd.

Answer `[question-nobody-places]` with "yes": `nobody` is a You reason under Blocks delivery, and fleetd emits one escalation per `nobody` episode, keyed and timed like the idle notification.

Answer `[question-idle-clock]` before the run-log slice is dispatched, and state the upgrade's one extra notification per stalled slice as accepted or prevented.

Move the two run-log slices first in `## Slices`; they stand alone and carry the factory value.

Move the strip, the table and the lanes (variant B) into a later plan or mark them deferred, so this plan's approval does not commit the W50 fleet to drawing work.

File the two motivating incidents as their own issues: the notifier answering `unaskable` twelve times while the tick loop stopped, and the fixer start refused with "no gate bundle". Also file `conflict-attempts-spent` holding with no escalation (`slice-pr-next.ts:439`). The view must not be the only response to them.
