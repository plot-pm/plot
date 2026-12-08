# Panel round 2: a-finding-gets-a-route-inside-its-sprint

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, factory-fit), on the plan as amended at `80f538428`. All three confirmed that the round-1 amendments 1–7 hold here and amendment 8 moved to `a-sprint-ticket-joins-its-sprint` (#4046), and that the code citations match main. operator counted the run log (2,112 findings in 32 days); none ran the project's tests. The plan has ten slices; factory-fit accepts ten over one goal and asks for no second split.

## What all three found

- **The completion results miss the expected fixer-first paths (all three).** `sprintFindings` derives a result from the reviewer's route only, so a HIGH routed `ticket` that the fixer then fixes, a HIGH routed `fixer` whose budget is spent and whose ticket covers the head, and a fixer reroute on a head with a reviewer route get no result. A MEDIUM `ticket`/`next-sprint` beside a HIGH ticket can count both ways. Route lines carry no finding key, so "one row per finding across heads" cannot be computed. `drop` is a valid route that no reviewer can write and no result counts. Required: results defined by the action taken, `ticketed`/`deferred` limited to HIGH, a named finding key, and `drop` writable or removed.
- **A `next-sprint` HIGH whose ticket does not open stalls with no exit (correctness, operator).** The hold starts only once a ticket covers the head; until then `whoseTurn` answers `fleet` (`whose-turn.ts:59-69`), nobody is notified, and `route-decide` refuses `not-held` — the likely path, since the one `ticket-open` on this machine failed `tracker-unaskable`. Required: start the hold from the route, answer `nobody`, and let `route-decide fixer` act on that head.
- **`highArm`'s four inputs have no stated order (all three).** The `route-decide` record, the reroute, the spent budget and `headRoute` interact: after `route-decide fixer` a reroute to `next-sprint` re-holds the head and a second decision is refused `already-decided`; the budget counts across heads, so the `next-sprint` check must precede it or a spent budget writes `success` on a head sent to the next sprint. Required: the order as a list, with tests for both cases.

## Where they add to each other

- correctness: the writer's "no route line yet for this PR and head" check loses findings after a partial write or when a reroute line comes first, and misses MEDIUM-only PRs that merge before it runs; no fleet test shows a person's accept writes `success`.
- operator: slice 1 refuses the `unrouted HIGH: routes-refused` line fleetd is meant to write; nothing is said for verdicts with no `Routes:` line (every open PR at rollout). Volume is about 66 route lines a day (+29% run log), 69% LOW lines nothing acts on; a week's sprint could put about 460 rows into the tracked `## Findings` table — count LOW once per PR. `### Person touches` omits `continue`, `restart`, `amend` and taking a hold, the costliest acts.
- factory-fit: `ticketed` counts when a ticket covers the head even if it does not close in the sprint, and a reasoned MEDIUM `next-sprint` counts as `recorded` (not counted) — both differ from the story's measure (story:396) and the plan should list them. A HIGH routed `next-sprint` now waits for a person where today it reached accepted with none, so the person-touch count can rise: say so, so the first closed sprint is not read as a regression. Slice order: the `route-next-sprint` hold lands in slice 6 but its exit only in slice 9, and between slices 7 and 8 a rerouted head gets a refused accepted-status write each pass.

## A shared blind spot

All three tested the rules on one PR. None asked about rollout: when slice 1 lands, every open PR and every finding already reviewed has no `Routes:` line, and the measure for the sprint in progress mixes routed and unrouted heads. The plan should state the cut-over — from which sprint the measure counts, and what an unrouted pre-rollout finding reads as.

## Required amendments

1. Define each result by the action taken (fixed, ticket opened and closed in sprint, deferred with a reason, dropped with a reason, recorded), limit `ticketed`/`deferred` to HIGH, name the finding key matched across heads, and make `drop` writable by the reviewer or remove it; list each divergence from the story's measure.
2. Start the `next-sprint` hold from the route, answer `nobody` in `whoseTurn`, and let `route-decide fixer` act on that head; name the outcome when the ticket open fails.
3. State `highArm`'s input order as a list (person decision, next-sprint, reroute, budget, headRoute or as decided), with tests for the decide-then-reroute case and the spent-budget-on-next-sprint case.
4. Make the route writer idempotent per finding (not per head), cover MEDIUM-only PRs before merge, accept the `unrouted` line in slice 1, and name what a verdict without `Routes:` writes.
5. Count LOW once per PR in the close table, and add `continue`, `restart`, `amend` and hold-taking to the person writers.
6. Reorder so the hold and its exit land together, and so the accepted-status condition lands with the reroute.
7. State the rollout cut-over and that the person-touch count can rise.

Verdicts: `r2-correctness.md`, `r2-operator.md`, `r2-factory-fit.md` in this directory; round 1 in `panel.md`.
