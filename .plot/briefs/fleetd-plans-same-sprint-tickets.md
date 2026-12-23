## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: fleetd plans same-sprint tickets)

- **Plan (canonical):** docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md on the default branch
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/fleetd-plans-same-sprint-tickets` (base: default branch)
- **Ends as:** one PR to the default branch
- **Review of the code:** per repo convention (`Review: pr`)

All three `waits:` prerequisites have merged: `feature/auto-admit-switch` #4068, `feature/ticket-route-per-head` #4065, `feature/fleetd-acts-on-routes` #4074. Two slices wait on this one: `feature/ticket-plan-retry` and `feature/cycle-admits-sprint-tickets`. `feature/cycle-plan-approval` waits on it indirectly.

### What to build

A fleetd pass that plans a ticket. Today a finding routed `same-sprint` gets a ticket (`auto-ticket.ts`) and nothing plans it, so a person runs `/plot-idea` for each one: 182 items were added to sprints by hand, 5.3 to 6.2 per sprint (story `feature-shapes`). With `Auto-admit` on, the new pass reads each ticket record, and for the ticket it picks it writes a start record and starts the `Idea command` once. A run that ends, or a record that never got a pid, settles into one of two outcomes: `plan-written`, or a `nobody` line with the cause `ticket-plan-missing`.

New code, each a new file unless noted:

- `packages/domain/src/rules/idea-prompt.ts` — `ideaPrompt`, pure text. Test file `packages/domain/test/idea-prompt.test.ts`.
- `packages/domain/src/rules/ticket-plan-run.ts` — `ticketPlanRun`, which reads a start record as `in-flight`, `lost`, `held`, `ended` or `retry-allowed`. Test file `packages/domain/test/ticket-plan-run.test.ts`.
- a start-record entity and store under `.plot/state/ticket-plans/<key>.json`, one file per ticket, written by rename like `ticketRecordFile` (`packages/domain/src/adapters/ticket-record/ticket-record-file.ts`). It follows the entity, port, adapter split of the ticket record. Its schema carries a version literal, so a future file reads `unreadable` and never `none`.
- `packages/fleet/src/shared/auto-ticket-plan.ts` — the pass, called from `auto-writes.ts` after `runAutoDesignPass` (`:151`). Test file `packages/fleet/test/unit/auto-ticket-plan.test.ts`, named by the plan.

The pass has two halves and they run in this order every pass: settle, then start. Settling reads no switch, because a settle starts nothing. Starting reads `readSwitch(opts, 'autoAdmit')` first. `runAutoDesignPass` (`auto-design.ts:507-515`) has the same shape: it settles the runs it started before it asks what may start.

### Decisions the plan settles — do not re-derive them

- **The start record is written before the spawn** (`[decision-idea-start-record]`). Write `{ticket, pr, head, at}`, then spawn, then add `pid` and `pidStartedAt` through `onStarted` (`BoardRunSpec.onStarted`, `board-run.ts:57`). The model is `fixer-attempts.ts:55`. The test asserts the record exists at the moment the spawn mock is called. A crash between the two writes leaves a record with no pid, which is what the next decision reads.
- **A record with no pid is a run in flight for 10 minutes, then lost** (`[decision-no-pid-start-record]`). `lost` settles `start: 'lost'` and writes the `ticket-plan-missing` line. An unparseable record holds the ticket and logs once: starting again writes a second plan for one ticket. Do not read an unparseable record as `none`.
- **One Idea run per pass, and none while one of fleetd's Idea runs lives** (`[decision-idea-cap]`).
- **The plan search reads three places and a failed read starts nothing** (`[decision-plan-search]`). The places are `origin/<default>`, each `origin/idea/*` ref, and the heads of open PRs. The match is `planOfIssue` (`packages/domain/src/rules/plan-reference.ts:305`), because `#3006` and `3006` are one key and `PROJ-123` is another. An unread ref is not proof that no plan exists. This runs before a start and before a settle. `openPrHeadsOf` (`packages/fleet/src/shared/auto-dispatch.ts:49`) returns head branch names read from the PR index, so read the plan text at those heads through git (`git show origin/<head>:<file>`), not through the index. It answers the empty set where the backend or the index cannot be read, which here is not an answer: it must start nothing, so read the failure and do not treat the empty set as "no open PRs".
- **A run that writes no plan is named once and never retried by fleetd** (`[decision-no-plan-outcome]`). `ended: 'no-plan'` plus one `nobody` line `ticket-plan-missing`. The retry controller is the next slice (`feature/ticket-plan-retry`), so this slice writes nothing that clears `ended`.
- **Switch off: no start, no signal, still settle** (`[decision-auto-admit-off-in-flight]`). The switch stops new starts and kills no run. A run that ended while it was off still writes its `nobody` line. The test names "also with Auto-admit off".
- **The prompt carries `Type: bug` and no `Design:` line** (`[decision-idea-prompt]`). Without a Type an unattended `/plot-idea` writes no plan and exits 0 (`skills/plot-idea/SKILL.md:336-340`). A `Design:` line would have the fleet decide design, which a person does (`:273`); with no line the run writes `State: Draft`. The test asserts no line starts with `Design:`.
- **A ticket is planned only where every covered head is routed `same-sprint`** (`[decision-ticket-route-gates-planning]`). A head with no route, a record with no `routes`, and a head routed `next-sprint` each plan nothing. Read `TicketRecord.routes` (`packages/domain/src/entities/ticket-record.ts:49`) and plan only an `opened` record: `pending` is not a ticket.
- **Jira keys keep their spelling.** `Issue: #12` on the git host, `Issue: PROJ-123` on Jira, passed and matched in the tracker's own spelling.

### Three places where the plan and the code disagree

Measured on `origin/main` at `0d18fc663`. Report each in the PR body. The first two have a recommendation, so follow it and say so.

1. **The ticket record has no `at`, no title and no finding text.** The `opened` variant holds `v`, `pr`, `ticket`, `id`, `heads` and `routes` and nothing else (`ticket-record.ts:42-50`). The plan orders tickets by "oldest `at`" and builds the prompt from "the finding's head, severity and text from the ticket record". Neither field exists. **Recommendation:** order by PR number ascending, which is stable and needs no new field, and read the finding from the review verdict file at `reviewVerdictPath(repoRoot, pr, head)` (`auto-fixer.ts:175`), as `auto-ticket.ts:124` already does through `readVerdictFile`. The ticket title is `reviewIssueTitle(pr)` (`rules/review-issue.ts:20`). Do not add fields to `TicketRecordSchema`: `TICKET_RECORD_VERSION` is 1 and a changed shape strands every record on disk as `unreadable`.
2. **A verdict file that cannot be read.** `readVerdictFile` answers `null` for an absent file. A ticket whose finding cannot be read has nothing to put in the prompt: start nothing, log once, and settle nothing, the same way a failed ref read does. Do not write a prompt with an empty finding.
3. **`ideaPrompt` already has a neighbour.** `composeIdeaPrompt` in `packages/board/src/server/idea.ts:278` builds the prompt for the board's issue route. `packages/fleet` does not import `@plot-pm/board`, and the plan puts `ideaPrompt` in the domain. Write the domain rule new. Do not move or edit `composeIdeaPrompt`, and copy no text from it: its prompt asks for `Issue: #<n>` only, and this one needs the tracker's own spelling.

### The run's tree, and the runner

The Idea run moves HEAD, because `/plot-idea` checks out `idea/<slug>`. Start it in its own detached worktree cut from `origin/<default>` and never in `opts.repoRoot` (`idea.ts:470-504`, `prepareIdeaTree`: measured 2026-08-25, a run in the board's checkout left it on an `idea/` branch and a row inherited that branch's PR). `prepareIdeaTree` is in the board package, so write the fleet-side equivalent, with its path under the agent log dir. A worktree that cannot be made is a refused start (`start: 'failed'`), never a fallback to the main checkout.

Start through `startBoardRun` with `role: 'idea'`, `fragmentKey: 'Idea command'`, `env: { PLOT_UNATTENDED: '1' }` (`idea.ts:826-834` is the model). `startBoardRun` answers `refused` where `Idea command` is absent or `none`, where the board has left runs to itself (`leftToTheBoard`, `board-run.ts:189`), and, on `Agent runner: sdk`, where fleetd carries no SDK connector (`agent-run-for.ts:104-112`). Each of those settles `start: 'failed'` and logs once. None of them is a `ticket-plan-missing`: no run happened.

`startBoardRun`'s `onEnd` callback is called only for an in-process run. A `command` run started with `detached` outlives the process and calls no `onEnd`. Use the pid and the pass's own settle, as `designRunGoing` does for the design run, rather than waiting on a callback that may never come.

### The `nobody` line

The existing path writes a `nobody` line after it notifies, from a PR row: `step: 'nobody'`, `branch: row.head`, `pr`, `head`, `outcome: encodeNotifyOutcome(status, [cause])` (`auto-fixer.ts:711`). `nobodyEpisodeKey(branch, head, cause)` (`rules/whose-turn.ts:82`) is what holds each line to once. A ticket plan has no branch of its own, and the Delivery tab reads `nobody.cause` off an open PR row (`delivery-readings.ts:325`). Attach the line to the finding's PR: `pr` is the record's PR, `branch` that PR's head branch, `head` the covered head. Read how `whose-turn.ts` places an unknown cause before you pick the wording, and say in the PR what the Delivery tab shows for it. The placement `no-actor` and the Retry action belong to the next slice. This slice writes the line and nothing in the board app.

### Done when

The plan's slice `tests:` line is the specification. Lifted assertions, each of which a naive implementation passes without:

- **The start record exists before the spawn.** A pass that writes the record after the spawn passes every other test and starts the ticket twice after a crash.
- **A second pass, and a pass after a restart with the record present, start nothing.** The restart case reads the record from disk with a new world object, not from memory.
- **A failed ref read settles nothing and starts nothing.** A search that treats a failed `git ls-remote` as "no plan" passes the happy-path tests and writes a second plan.
- **A plan on an `origin/idea/` ref and a plan on an open PR head each settle `plan-written`.** The first catches a search of `origin/<default>` only, which finds nothing while the plan PR is a draft: that is where an unattended `/plot-idea` leaves its plan.
- **A ticket with one head routed `next-sprint`, and a head with no route, start nothing.**
- **With `Auto-admit` off: no start, no signal to a live run, and an ended run still writes its `nobody` line.**
- **A lost record (no pid, 11 minutes old) writes the same line; at 9 minutes it reads in flight.**
- **Two tickets in one pass: one start, the lower PR number first.** Then a ticket whose run is live: no second start while that run lives.
- **The `nobody` line is written once.** A second pass, and a pass after a restart with the same run log, append no second line.
- **A Jira key `PROJ-123` is passed as `Issue: PROJ-123` and matched as `PROJ-123`.**

Plus: a changeset that names the package (`plot` or `@plot-pm/board`, nothing else; `scripts/check-changeset-packages.sh`), the description first and the `bumps:` block last, with a `plan:` line naming this plan. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell change. If one appears, pay for it in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle.

New functions are arrows. The layering rule holds: the domain rules take readings as values and spawn nothing; the pass in `packages/fleet` reaches git, the host and the process only through the existing adapters and `startBoardRun`. The CI spawn ratchet counts direct `spawn` and `execFile` in `*.ts` under `packages/` outside `adapters/`, and fails when the number grows. Add none.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Do not commit a rebuilt `board-server.mjs` or any other generated bundle: `scripts/check-no-bundle-diff.sh` refuses it.

The plan's "Docs to update" lists the fleet settings documentation naming `Auto-admit`, which `feature/auto-admit-switch` covered, and CLAUDE.md text for `admit` and `ticket-plan-retry`, which later slices own. This slice adds one line: `skills/plot/scripts/README.md` needs a row only if you add a script, and you should not. If `.plot/state/ticket-plans/` needs documenting, put it where `.plot/state/tickets/` is documented (`git grep -n "state/tickets"`).

### Scope guard

This branch owns the new files above, their tests, the one call in `auto-writes.ts`, the changeset, and any export line the adapter and entity need in `packages/domain/src/adapters/index.ts`. It does not touch:

- `fleet-settings-store.ts` and the board's switch UI (`feature/auto-admit-switch`, merged);
- `ticket-record.ts`'s schema and `auto-ticket.ts`'s open and status logic (merged route slices own them);
- `plot-sprint-member.mjs`, `sprint-member.ts`, `plot-state-gate.sh` and `plot-state-receipt.sh` (`feature/cycle-admits-sprint-tickets`, `feature/admission-line-receipt`);
- the `ticket-plan-retry` controller, `ticketPlanRetry` and `ticketPlanRetryAction`, and the Delivery tab's Retry action (`feature/ticket-plan-retry`);
- the Interrogate and approval passes (`feature/cycle-plan-approval`).

If you find something the plan did not anticipate, report it rather than improvising outside scope.
