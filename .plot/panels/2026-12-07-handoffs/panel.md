# Panel: handoffs

Reconciled 2026-12-07. Mechanism: `unanimous amend` (correctness, operator, factory-fit). correctness and operator read the code and counted this machine's live `run-log.tsv` (6,972 lines); factory-fit read the code, the manifesto and this week's sprints and issues. None ran the project's tests.

## What all three found

- **The run-log defects are real and larger than the plan says, and they are the part worth building first.** 4,822 of 6,972 lines (69 %) carry an empty plan and are never read back (`run-log-file.ts:87`); the plan's list of empty-plan writers misses `correction` (`worker-loop.ts:2102`, all 121 lines). 656 of 659 `notified` lines read `1970-01-01` because the idle episode's start defaults when nothing reads back (`slice-idle.ts:65`, `registryd-main.ts:2359-2368`). fleetd's dispatch lines name no branch (`auto-dispatch.ts:213`, all 1,249), so no strip can place a `D` on a slice. A person's `plot-ask merge` writes no line. fleetd itself consumes these lines (idle notification, corrections), so fixing them improves the factory, not only the view.
- **Fixing the read-back changes behaviour the plan says the opposite about.** Today the idle rule notifies at most once per branch for its whole life; once lines read back, every stalled episode can notify again — more notifications, not fewer as `[question-idle-clock]` states (correctness, factory-fit). Settle that rule before the run-log slice starts.
- **The turn chip mostly restates what the Delivery tab shows; `Nobody` is the only new value, and as a chip it has no action.** A You row is the person's turn by definition, the By cell names the acting agent, and conflicts and questions already have their words (`conflictActionOf`, `blocked`) (operator). fleetd already reaches dead ends nothing moves — `conflict-attempts-spent` (`slice-pr-next.ts:439`), `ci-red-attempts-spent` (`:373`) — while spent review attempts already open a ticket (`:310-336`) (factory-fit). The plan's own motivating case, a fixer start refused before launch, leaves no `fixer-attempts` field to read (correctness).

## Where they differ

- **What `Nobody` becomes.** factory-fit: fleetd computes the turn as a domain property, publishes it, places a `nobody` row under You › Blocks delivery, and sends one escalation — a state the factory acts on. operator: make it a You reason with a verb, or drop it. correctness: it cannot be shown without fleetd's next step, which the plan leaves open. These agree that a passive chip is not enough; factory-fit's is the version that reduces a person's need to watch.
- **The strip and the views.** operator and correctness: the strip needs a tested rule collapsing repeats (one branch has 1,079 identical `failed: pr-not-open` merge lines; 3,371 failed merge lines in all), and two more columns do not fit the Work items grid at 640 px; operator would drop the lanes and keep the Handoffs table only for post-mortems. factory-fit: strip, table and lanes serve watching, nothing in the factory reads them, so defer them.

## A shared blind spot

All three read the run log as the source of truth for a turn. None asked whether fleetd's own decision for a slice each tick (`slicePrNext`'s arm and its hold reason) is the better source: it is what actually moves the slice, it exists every tick, and a "nobody" there is a hold with no arm — exactly the dead end the factory should repair or escalate. Reading the turn from the decision rather than reconstructing it from log lines would also avoid the dedup and branchless-dispatch problems.

## What the panel means for the person's question

Does it make sense? The measurements behind it do; the plan's centre of gravity does not. As a factory, Plot gains from the run-log repairs and from turning "no actor will move this" into a fleet decision with an escalation — not from more cells that describe watching.

## Required amendments

1. Reorder: the run-log repairs (read back every line, `correction` and fleetd writers name their plan, dispatch lines name their branch, `notified` carries its send time, `plot-ask merge` writes a line) become the first slice, with the idle-notification rule settled first.
2. Turn `Nobody` into a fleet state: fleetd derives the turn from its own per-slice decision (`slicePrNext` arm or hold), a hold with no arm is `nobody`, it places the row under You › Blocks delivery with a verb, and fleetd sends one escalation; cover `conflict-attempts-spent`, `ci-red-attempts-spent` and a refused fixer start.
3. Drop the turn chip for rows whose turn the tab already states; keep only what is new.
4. Defer the strip, the Handoffs table and the lanes to a later plan; if the strip stays, it needs a repeat-collapsing rule and a 375 px / 640 px placement with an overflow test.
5. File separately: the merge pass's repeated `failed: pr-not-open` retries (1,079 on one branch), and the conflict hold that nothing escalates.

Verdicts: `correctness.md`, `operator.md`, `factory-fit.md` in this directory.
