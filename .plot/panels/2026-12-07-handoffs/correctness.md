# Correctness juror: handoffs

Position: amend

Plan read at `643749fdd` in the panel-handoffs worktree. Code read at the same commit. Data measured on 2026-12-07 from this checkout's `.git/.plot/state/run-log.tsv` (6972 lines, every line 7 fields).

## 1. Problem and claims on main

Gap 1 is true and larger than the plan states. `decodeRunLogLine` returns `null` for an empty `plan` (`packages/domain/src/adapters/run-log/run-log-file.ts:87`). The five cited writers set `plan: ''` (`packages/fleet/src/shared/auto-review.ts:364`, `auto-fixer.ts:279`, `auto-merge.ts:119` and `:152`, `auto-ticket.ts:279`).

The plan misses a sixth writer: the worker loop's `correction` line sets `plan: deps.slug ?? ''` (`packages/fleet/src/server/entry/worker-loop.ts:2102`), and `deps.slug` comes from `PLOT_SLUG ?? ''` (`worker-loop.ts:2894`). On this machine 121 of 121 `correction` lines carry an empty plan. The plan's sentence "a strip drawn from `read()` today would show dispatches, corrections and notifications only" is false for corrections.

Measured share of unreadable lines on this machine: 4822 of 6972 (69 %) — merge 3482, ci-rerun 700, review-start 273, fixer-start 154, correction 121, fixer-end 91, ticket-open 1. Every dispatch, deliver, notified, release-review, release-notified and fresh-agent line names a plan.

A further gap the plan does not name: fleetd's dispatch line names no branch (`packages/fleet/src/shared/auto-dispatch.ts:213`, `branch: ''`); 1249 of 1249 dispatch lines here have an empty branch. The strip's per-slice `D` and B's "fleetd → worker dispatch" row cannot be joined to a slice from the run log as it is written today.

Gap 2 is true, and the measurement repeats here: 656 of 659 `notified` lines read `1970-01-01T00:00:00.000Z`. `at` is the episode start (`registryd-main.ts:2359-2368`), and `UNMOVED_EPISODE_START` is the epoch (`packages/domain/src/rules/slice-idle.ts:65`).

The cause is wider than "no earlier moved line". The idle readings pass `createdAt: ''` for every desk (`registryd-main.ts:1484`), and no readable `moved` line ever names the slice's branch: dispatch lines carry no branch, and correction, review-start, fixer-start and ticket lines are dropped by the decoder. So the episode start is the epoch for almost every slice, the episode key `(branch, 1970)` never changes, and the idle rule notifies at most once per branch for the branch's whole life. Gap 2 is mostly a consequence of gap 1 plus the branchless dispatch line.

Gap 3 is true: 404 of 660 `notified` lines carry the branch as their plan (`registryd-main.ts:2359`, `planOf(...) || branch`).

Gap 4 is true: `packages/domain/src/workflows/merge.ts` contains no run-log write, and `plot-ask.mjs merge` reaches `mergeAt` at `packages/board/src/server/entry/main.ts:335`.

"Nothing reads the outcome of a `notified` line" is true: `recordedEpisodes` reads only `branch` and `at` (`registryd-main.ts:1496-1503`), and no other source names the step.

"Nothing under `packages/board/src` names the run log" is true (grep for `run-log`, `runLog`, `RunLog` returns no file).

"The fleet tests pass the in-memory `runLogFixture`, which runs no decoder" is true (`packages/domain/src/adapters/run-log/run-log-fixture.ts:20`).

The named domain symbols exist: `DeliveryGate` (`packages/domain/src/rules/delivery-placement.ts:30`), `AgentRole` (`:109`), `youCaseOfItem` (`:353`), `placeDelivery` (`:452`), `conflictActionOf` (`rules/conflict-action.ts:61`), `statCache` (`packages/board/src/server/stat-cache.ts`), `FLEET_POLL_MS = 4_000` (`packages/board/src/app/App.tsx:55`). `slicePrNext` has callers only in fleetd (`auto-merge.ts`, `auto-ticket.ts`), as the plan says.

The adopting repository's run (21 to 26 November) is not on this machine, so its counts (four questions in 44 minutes, twelve `unaskable` notifications, 24 minutes after the second refused fixer start, 19 of 40 lines) are unverified here. The local data shows the same 1970 pattern at a larger scale, so the claim is credible.

## 2. Does the plan solve it, slice by slice

The proposed rules can be domain properties with unit tests. `whoseTurn(placement, reading)`, `sliceSteps(lines, records)` and `handoffsOf(steps)` take readings as values and return values, which is the shape the layering rule asks for. `WorkItemReading.agentsRead` (`delivery-placement.ts:85`) already separates "no agent acts" from "the agents were not read", so `nobody` versus `unread` is expressible.

The tracer does not prove what it claims. Its "Proves" line says the turn is derivable from readings the board already holds, but `nobody` needs fleetd's next step, which the board does not compute, and the plan itself leaves that read open (`[question-next-step-read]`). Without it the tracer can only answer `nobody` from `fixer-attempts`. That record carries `start: 'failed'` for a launched start that failed (`packages/domain/src/entities/fixer-attempts.ts:71`); I found no field for a start refused before launch, which today is recorded only as a `fixer-start failed: <why>` run-log line that the decoder drops. The plan's own motivating case (a fixer start refused twice) is therefore not visible to the tracer as cut.

The run-log slice is landable alone with a failing-first test: a decoder test over a line with an empty plan, and a writer test per step that asserts the named plan. It must include the correction writer, or corrections stay unreadable while the idle clock changes for every other step.

`[question-idle-clock]` states the direction of the effect wrong. The plan says reading the new `moved` lines means "fewer idle notifications". Today each branch gets one notification for its whole life because its key is fixed at 1970. Once moved lines are readable, each new moved line opens a new episode, and each stalled episode can notify. The likely effect is more notifications over a slice's life, not fewer, and the first upgrade notifies again for every stalled slice whose episode start moves off 1970.

The times-and-hands slice is landable alone. A `notified` outcome suffix is safe for every released reader. The estate's existing outcome-suffix format is `status: payload` (`encodeNotifyOutcome`, `packages/domain/src/rules/release-prepare.ts:156`, parsed by `lastNotifiedChangesets` at `:171`); the plan's `sent; at=<ISO>` is a second format for the same job.

The strip slice inherits a data-volume problem the plan does not name. `logMergeAttempt` writes a line on every attempt with no dedupe (`auto-merge.ts:108-128`, unlike `merge-hold` at `:149`). Here 3371 of 3482 merge lines are failures: 1972 `pr-not-open`, 802 `checks-not-green`, 582 `default-branch-unsettled`. A "last N steps" strip over decoded lines would show mostly repeated merge failures. `sliceSteps` needs a collapse rule, or the merge writer needs the same once-per-reason key the other writers use.

The table and lanes slices are landable after the strip; each can carry a pure-rule unit test over catalogue fixtures, as the plan states.

## 3. Cost and the smallest version

The cheapest high-value part is the run-log read-back slice, not the chip. It makes 69 % of the log readable, and it makes the idle notification rule work as designed for the first time. It changes fleetd behaviour, so it must ship with `[question-idle-clock]` decided.

The smallest useful view is the chip with `nobody` only once fleetd publishes its next step per PR on the snapshot the board installs. A chip that derives `nobody` without it either answers `unread` for most PR rows or guesses.

The view parts (strip, table, lanes) add new rules and a new board read of three to five records; they displace nothing in the W50 sprint, which commits to an axsy Bitbucket run and its bugfixes and names none of this.

## 4. Fit with the unattended factory

The run-log fixes reduce the need for a person: they make the idle notification fire once per stall rather than once per branch, and they give fleetd's own readers (idle, a future stall rule) the PR steps they currently drop. `nobody` as a You reason (`[question-nobody-places]`) would also reduce it, because it turns a silent 24-minute or 4-day stall into a placed row.

The chip, strip and lanes describe the run better to a person; they do not move a slice. That is useful for diagnosing a run like the axsy one, but it does not by itself shorten the path from approved plan to merged PR.

## 5. Changes before approval

Add the `correction` writer (`worker-loop.ts:2102`) to gap 1 and to the read-back slice, and correct the sentence that corrections read back today.

Name the branchless dispatch line (`auto-dispatch.ts:213`) as a gap, and either add the branch to new dispatch lines in the read-back slice or state how the strip joins a dispatch to a slice.

Restate gap 2's cause as the consequence of gaps 1 and the branchless dispatch, with the measured 656 of 659, and state that the idle rule today notifies at most once per branch.

Correct `[question-idle-clock]`: reading moved lines yields one notification per stalled episode, which is likely more than today, not fewer, and decide it before the read-back slice is dispatched.

Decide `[question-next-step-read]` before approval, or cut the tracer so that it claims only what `fixer-attempts` and the placement can answer, and name which record carries a fixer start refused before launch.

Add a collapse rule for repeated identical steps to `sliceSteps`, or dedupe the merge writer, and cite the 3371 failed merge lines.

Use the existing `status: payload` outcome format for the `notified` send time, or state why a second format is needed.
