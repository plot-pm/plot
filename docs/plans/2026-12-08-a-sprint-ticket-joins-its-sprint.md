# A sprint ticket joins its sprint

> Behind an `Auto-admit` switch that is off by default, fleetd starts the `Idea command` once for each ticket whose covered heads are all routed `same-sprint`, names a run that writes no plan, and runs `admit`, which adds the ticket's Approved plan to the running sprint without a person where the ticket comes from a finding on a PR of a current sprint item; a gate refuses an admission line that `admit` did not write.

## Status

- **State:** Draft
- **Type:** feature
- **Assignee:** jwloka
- **Sprint:**
- **Issue:**
- **Story:** feature-shapes
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- The `Auto-admit` switch, off by default, turns fleetd's ticket-planning pass and its admission pass on and off, and the board's fleet controls show it.
- fleetd starts the `Idea command` once for each ticket whose record routes every covered head `same-sprint` and that no plan's `Issue:` names, writing the start record before the start.
- A ticket-planning run that ends with no plan naming its ticket writes a `nobody` line with the cause `ticket-plan-missing`, and fleetd starts no second run for that ticket.
- `plot-sprint-member.mjs admit` adds an Approved plan to the running sprint without a person where its ticket comes from a same-sprint finding on a PR of a current sprint item, and writes "admitted by the cycle" as the scope-change line.
- `admit` refuses `plan-not-approved`, `already-member` and `auto-admit-off` besides the conditions of the admission.
- `plot-state-gate.sh` refuses a commit that adds an "admitted by the cycle" line for which `admit` left no receipt.
- fleetd runs `admit` for each Approved plan whose `Issue:` names a ticket record, and logs each refusal once per plan and reason in the run log.

<!-- Board impact: one new switch (`Auto-admit`) in the fleet controls beside `Auto-design`; one new `nobody` cause (`ticket-plan-missing`) that the Delivery tab places under You with the reason `no-actor`; one new state record per ticket under `.plot/state/ticket-plans/`; one new scope-change line wording in a sprint file. No change to the plan format, the plan template or the `docs/plans` layout. -->

## Motivation

The numbers in this section come from the story [feature-shapes](../stories/feature-shapes/STORY-feature-shapes.md), measured there on 2026-12-08 in this repository, and from the panel of 2026-12-08 on its step-1 plan. The code claims are verified on `origin/main` at `f37d68c7e` on 2026-12-08.

- **A person admits every ticket added during a sprint.** 182 items were added during sprints; since the fleet started, 6.2 per sprint in W40 to W45 and 5.3 in W46 to W51, each with a scope-change line "approved by <person>" (story, "Sprint-goal data"). `plot-sprint-member.mjs` refuses every write under `PLOT_UNATTENDED=1` (`packages/board/src/server/entry/sprint-member.ts:237-240`), so no unattended path exists today. The story names this the largest person touch at sprint level.
- **Plan approval, not sprint membership, gates unattended work.** `planAutoDispatch` (`packages/domain/src/rules/auto-dispatch.ts:452`) contains no sprint test, so an Approved plan dispatches whether or not a sprint lists it. A plan that fleetd writes for a ticket is a Draft, and `Plan PRs: required` makes a person merge its plan PR before it is Approved. The admission moves a person's touch from the sprint write to the approval until `[question-who-approves-the-ticket-plan]` is settled.
- **The ticket path has almost no record.** This machine's run log held 7,398 lines on 2026-12-08, with one `ticket-open` line, outcome `failed: tracker-unaskable`, and `.plot/state/tickets/` held 0 records (panel of 2026-12-08, operator). Every condition of the admission starts from a ticket record.
- **fleetd's other unattended starts have a switch.** `runAutoDesignPass` reads `readSwitch(opts, 'autoDesign')` before it starts a design run (`packages/fleet/src/shared/auto-design.ts:515`), and the key is `Auto-design` (`packages/fleet/src/shared/fleet-settings-store.ts:71`). This repository runs `Auto-design: false` and `Auto-verify: false`.
- **Adding an existing member reprioritizes it.** `addSprintMember` (`packages/domain/src/transitions/sprint-member.ts:350`) moves a live member to the new tier rather than refusing (`:391`), so a second admission of the same plan would rewrite its tier.
- **The sprint-member check cannot see who wrote a line.** `check-sprint-members.sh` runs `plot-sprint-member.mjs check` over a PR's member lines and refuses a line that disagrees with the plan's `Sprint:` field; a hand-written line that cites a real member passes. `plot-state-gate.sh` refuses a `State:` change that the owning script left no receipt for, and that receipt is the mechanism an admission line can use.
- **A ticket key is not always a number.** `planOfIssue` (`packages/domain/src/rules/plan-reference.ts:305`) normalises `#3006` and `3006` to one key; a Jira tracker gives keys such as `PROJ-123`.

## Design

### Approach

- **`[decision-auto-admit-switch]` One switch, off by default, governs both passes.** `fleet-settings-store.ts` gains `autoAdmit` with the key `Auto-admit` beside `Auto-design`; an absent or unread key reads `false`. fleetd's ticket-planning pass and its admission pass read the switch first and start nothing while it is off. `admit` under `PLOT_UNATTENDED=1` refuses `auto-admit-off` while the switch is off; a person's `admit` from a session does not read it.
- **`[decision-ticket-route-gates-planning]` A ticket is planned only where every covered head is routed `same-sprint`.** The step-1 plan stores a route per covered head in the ticket record (`routes`, `[decision-ticket-carries-its-route]` of [a-finding-gets-a-route-inside-its-sprint](2026-12-08-a-finding-gets-a-route-inside-its-sprint.md)). A ticket with any covered head routed `next-sprint`, or with a covered head that has no route, is neither planned nor admitted. The pass and the admission read the ticket record, a state record, and no run-log line.
- **`[decision-fleetd-plans-the-ticket]` fleetd starts the `Idea command` for a same-sprint ticket.** Decided by the maintainer on 2026-12-08. On each pass with `Auto-admit` on, for each ticket record (`.plot/state/tickets/<pr>.json`) that `[decision-ticket-route-gates-planning]` admits, for which no plan's `Issue:` names the ticket (`planOfIssue`) and no start record exists, fleetd starts the configured `Idea command` once with the ticket and the finding as input, the way `auto-design.ts` starts the `Design command` (`agent-run-for.ts`, `board-run.ts`). The plan it writes carries `Issue: <key>` in the tracker's own spelling (`#<number>` on the git host, `PROJ-123` on Jira) and a `Done when`.
- **`[decision-idea-start-record]` The start record is written before the start.** fleetd writes `.plot/state/ticket-plans/<key>.json` with `ticket`, `pr`, `head` and `at` before it spawns the command, as the fixer's attempt is written before the fixer starts (`packages/domain/src/entities/fixer-attempts.ts:55`), then adds `pid` and `pidStartedAt`. A record keeps fleetd from starting the ticket twice, across a crash or a restart. A start the role command refuses settles the record with `start: 'failed'` and logs once.
- **`[decision-no-plan-outcome]` A run that writes no plan is named and not retried.** Where the record's pid no longer lives and no plan's `Issue:` names the ticket, fleetd settles the record with `ended: 'no-plan'` and writes one `nobody` line with the cause `ticket-plan-missing`, so the existing notification and the `no-actor` placement reach a person. fleetd starts no second run for that ticket. A person removes the record to allow a new run.
- **`[decision-admission-sprint-item]` A ticket's plan joins the running sprint only when it comes from a finding on a PR of a current sprint item.** `admitByCycle` (a new domain rule) admits a plan where all of these hold: the plan is Approved; the plan's `Issue:` names the ticket that `.plot/state/tickets/<pr>.json` records for PR `<pr>`; the ticket record routes every covered head `same-sprint`; the plan behind PR `<pr>` is on a live Must, Should or Could line of the one active sprint (`activeSprintOf`, `sprint-ticket-record.ts:165`) and is neither Delivered nor Released; the admitted plan is not yet a member of that sprint; and the admitted plan carries a `Done when`. It refuses `plan-not-approved`, `not-a-finding-ticket`, `not-same-sprint`, `item-not-in-sprint`, `sprint-ambiguous`, `already-member`, `done-when-missing` and the existing `addSprintMember` refusals by name.
- **`[decision-admit-verb]` Admission is a controller verb that may run unattended.** `plot-sprint-member.mjs admit <sprint> <slug> --pr <n>` asks `admitByCycle`, re-reads the sprint file and refuses `already-member` immediately before the write, then calls `addSprintMember` into Should and writes the scope-change line `Added [<slug>] to Should — admitted by the cycle: finding on #<n> of [<item>]`. It is the one verb of the entry that `PLOT_UNATTENDED=1` does not refuse, and it refuses `auto-admit-off` there while the switch is off. The admission reads no issue index, because CLAUDE.md states that no lifecycle decision reads `issues.json`.
- **`[decision-admission-receipt-gate]` A gate refuses an admission line that `admit` did not write.** `admit` leaves a receipt keyed `<sprint path>#admitted <slug>` through the receipt mechanism of `plot-state-receipt.sh`, and `plot-state-gate.sh` refuses a commit that adds an "admitted by the cycle" line with no matching receipt, naming `admit`. `check-sprint-members.sh` keeps its check of the cited item and makes no claim about the writer.
- **`[decision-fleetd-admits]` fleetd calls `admit`.** On each pass with `Auto-admit` on, fleetd finds Approved plans whose `Issue:` names a ticket in a ticket record (`planOfIssue`), runs `admit` for each one not yet a member of the active sprint, and writes one `route` line per admission. A refusal writes nothing to the sprint and is logged once per plan and reason; the run log holds the "once", so a restart logs no second line.

### Open Questions

- [ ] `[question-who-approves-the-ticket-plan]` A plan that fleetd writes for a same-sprint ticket is a Draft on an `idea/` branch, and `Plan PRs: required` means a person merges its plan PR before `admit` can run. Does the cycle's plan go through an unattended approval (for example a panel whose unanimous `proceed` approves it), or does approval stay a person's step? The first slice waits on this answer.
- [ ] `[question-admit-tier]` This plan admits into Should, so an admitted ticket never changes the sprint's Must commitment. The story names no tier.
- [ ] `[question-keeps-before-step-2]` The story's condition 3 asks that the admitted plan names the existing behaviour it must keep, but that list has no parsed spelling before step 2. This plan checks `Done when` only. Is a free-text keeps section enough to require now?

## Slices

### Auto-admit switch

- `feature/auto-admit-switch` — waits on `[question-who-approves-the-ticket-plan]`; `fleet-settings-store.ts` gains `autoAdmit` with the key `Auto-admit`, default `false`, and the board's fleet controls show it <!-- waits: feature/route-run-log-steps, feature/ticket-route-per-head --> <!-- builds: the Auto-admit switch --> <!-- tests: tests that fail before the change. packages/board/test/fleet-settings.test.mjs: a config with no Auto-admit key reads autoAdmit false (fails before: the field does not exist); "Auto-admit: true" reads true; an unparseable value reads false. packages/board/test/integration/fleet-settings.browser.test.ts: the fleet controls show the Auto-admit switch beside Auto-design -->

### fleetd plans same-sprint tickets

- `feature/fleetd-plans-same-sprint-tickets` — with `Auto-admit` on, fleetd writes the start record and then starts the `Idea command` once for each ticket whose record routes every covered head `same-sprint` and that no plan's `Issue:` names; a run that ends with no plan settles `no-plan` and writes a `nobody` line `ticket-plan-missing` <!-- waits: feature/auto-admit-switch, feature/ticket-route-per-head, feature/fleetd-acts-on-routes --> <!-- builds: fleetd's ticket-planning pass, the ticket-plan start record, the ticket-plan-missing outcome --> <!-- tests: tests that fail before the change. packages/fleet/test/unit/auto-ticket-plan.test.ts (new): a ticket record for PR 12 with every head routed same-sprint and no plan naming the ticket gets one Idea command start with the ticket and the finding, and the start record exists before the spawn call (fails before: no pass exists); with Auto-admit off nothing starts; a second pass, and a pass after a restart with the record present, start nothing; a ticket that a plan's Issue already names starts nothing; a ticket with one head routed next-sprint starts nothing; a head with no route starts nothing; an ended run with no plan naming the ticket writes one nobody line ticket-plan-missing and starts nothing on the next pass; a refused start settles start failed and logs once; a Jira key PROJ-123 is passed and matched as PROJ-123 -->

### Admission rule and verb

- `feature/cycle-admits-sprint-tickets` — `admitByCycle` and the `admit` verb of `plot-sprint-member.mjs` that runs under `PLOT_UNATTENDED=1`, with its scope-change line and the write-time `already-member` refusal <!-- waits: feature/fleetd-plans-same-sprint-tickets --> <!-- builds: admitByCycle, the admit verb --> <!-- tests: tests that fail before the change. packages/domain/test/admit-by-cycle.test.ts (new): an Approved plan whose Issue names the ticket of PR 12, every head routed same-sprint and PR 12's plan on a live Must line admits (fails before: no rule exists); a Draft plan refuses plan-not-approved; a Delivered item refuses item-not-in-sprint; a plan already on a live line refuses already-member; each other condition missing refuses by its name. packages/board/test/unit/sprint-member.test.ts: admit under PLOT_UNATTENDED=1 with Auto-admit on writes the member line and "admitted by the cycle: finding on #12 of [<item>]" (fails before: unattended refusal); with Auto-admit off it refuses auto-admit-off; add under PLOT_UNATTENDED=1 still refuses; a member line written between the rule's read and the write refuses already-member and leaves the tier unchanged -->

### Admission receipt gate

- `feature/admission-line-receipt` — `admit` leaves a receipt for its line, and `plot-state-gate.sh` refuses a commit that adds an "admitted by the cycle" line with no receipt <!-- waits: feature/cycle-admits-sprint-tickets --> <!-- builds: the admission receipt, the admission line refusal of the state gate --> <!-- tests: tests that fail before the change. packages/domain/test/state-transition.test.ts: a staged sprint file that adds an "admitted by the cycle" line with no receipt refuses and names admit (fails before: the gate reads State: lines only); the same line with the receipt passes; a scope-change line "approved by jwloka" passes. test/reconcile/sprint-member-gate.test.mjs: a hand-written admission line citing a live member is refused at the commit -->

### fleetd admits

- `feature/fleetd-runs-admission` — with `Auto-admit` on, fleetd runs `admit` for each Approved plan whose `Issue:` names a ticket in a ticket record and that is not a member of the active sprint, and logs each refusal once per plan and reason in the run log <!-- waits: feature/cycle-admits-sprint-tickets, feature/admission-line-receipt --> <!-- builds: fleetd's admission pass --> <!-- tests: tests that fail before the change. packages/fleet/test/unit/auto-admit.test.ts (new): an Approved plan whose Issue names PR 12's ticket, with every head routed same-sprint, gets one admit call and one route line (fails before: no pass exists); with Auto-admit off nothing is called; a second pass calls nothing; a refused admit logs once, and not again on the next pass or after a restart with the same run log -->

## Notes

Created on 2026-12-08 from the step-1 plan [a-finding-gets-a-route-inside-its-sprint](2026-12-08-a-finding-gets-a-route-inside-its-sprint.md) (plan PR #4042), whose panel of 2026-12-08 (panel.md in .plot/panels/2026-12-08-a-finding-gets-a-route-inside-its-sprint/) split the Idea pass and the admission off; amendment 8 of that panel is this plan's design. The story's section "Admission cycle" is its design source. The sprint file and the story are unchanged.

**Prerequisites:** every slice waits on step-1 slices it reads: `feature/route-run-log-steps` (the `route` step), `feature/ticket-route-per-head` (the route per covered head) and `feature/fleetd-acts-on-routes` (fleetd's route reading), named in its `waits:`.

**Docs to update:** CLAUDE.md, *The Master Agent Uses The Controllers*, names the `admit` verb as the one sprint write that runs unattended, its refusals and its receipt; `skills/plot/scripts/README.md` updates the `plot-sprint-member.mjs` row; the fleet settings documentation names `Auto-admit`.

**Proposed MoSCoW tier:** Should.
