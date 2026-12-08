Position: amend

## 1. Cause and code claims against main

The code claims hold on `origin/main` at `95395dfb7`. `plot-sprint-member.mjs` refuses every writer verb under `PLOT_UNATTENDED=1` (`packages/board/src/server/entry/sprint-member.ts:237-240`). `highStep` starts the fixer on a trusted `failure` bound to the head and reads no finding content (`packages/domain/src/rules/slice-pr-next.ts:356-374`); `FIXER_ATTEMPTS_BUDGET = 2` (`packages/domain/src/rules/fixer-attempts.ts:5`). `review.ts:644` writes `failure` exactly where `counts.high > 0`. `reviewRequestBlock` names PR, head, base, merge base, files and diff and nothing of the plan (`packages/domain/src/rules/review-verdict.ts:98-130`), and `review.ts:497-505` passes only those fields. `fixerPrompt` says "MEDIUM and LOW findings are not yours" (`packages/domain/src/rules/fixer-start.ts:87`). `RunLogStepSchema` holds no `route` or `person` step (`packages/domain/src/ports/run-log.ts:39`), and `main.ts:354` writes the `merge` line `merged by hand`.

One claim the plan leaves out is load-bearing for an operator: the run-log port says "Only the idle-slice rule (wave 2) reads it, and only to find when a slice last moved" (`packages/domain/src/ports/run-log.ts`, `RunLog` TSDoc). This plan makes two new readers act on `route` lines: `admitByCycle` (a sprint write) and the Idea pass (an agent start). The plan says only that no decision reads a `person` line. The port contract and CLAUDE.md must change with the plan, or the route condition must come from a record that is not the action log.

The idle rule reads only lines whose outcome is `moved` (`packages/domain/src/rules/slice-idle.ts:96`). `route` and `person` outcomes are free text, so they never reset a slice's idle clock. That is the correct behaviour, and the plan should state it so a later writer does not choose `moved`.

The ticket path the plan routes more work into has almost no production record on this machine. The run log (`.git/.plot/state/run-log.tsv`, 7,398 lines since 2026-11-06) holds 157 `fixer-start`, 93 `fixer-end`, and exactly one `ticket-open`, outcome `failed: tracker-unaskable` (PR #3502, 2026-11-17). `.plot/state/tickets/` holds 0 records. Every admission condition starts from a ticket record, so on today's evidence the admission cycle has nothing to read.

## 2. Slices, order and tests

The order can land: slice 1 (steps) before 2 (person lines) and 5 (fleetd routes); 3 (reviewer routes) and 4 (arm reads routes) before 5; 6 after 5; 7 needs only 1; 8 to 10 need 1, 3 and 5. Each slice names a test that fails before the change.

MEDIUM findings get no route line and no ticket as written. Slice 5 writes "one route line per finding when it acts on a step", and `highArm` acts only where `plotReview` is `failure`, which needs a HIGH. A PR with MEDIUM findings only reads `success`, the arm answers `none`, and nothing writes. The story's own count is 123 of 258 first-pass PRs with open MEDIUM findings (`[decision-medium-free-first-pass]`). The Changelog and Motivation claim the record covers every severity; no slice builds that. A MEDIUM routed `ticket` opens no ticket, so it can never reach admission either. Add a slice, or a clause in slice 5, that writes the route lines of every verdict fleetd reads once per head (keyed so a tick does not repeat it), and state whether a MEDIUM routed `ticket` opens a ticket.

`routeOutcome` accepts `drop`, but the reviewer's vocabulary is `fixer|ticket|next-sprint` and no slice writes `drop`. The reviewer's `ticket` becomes the log's `same-sprint` with no stated mapping. Name the mapping in `[decision-route-record]` and either give `drop` a writer or remove it.

Slice 10's "logs a refusal once per plan and reason" and slice 8's "logs a refused start once" do not say where the "once" lives. An in-memory set repeats every refusal after each fleetd restart. Name the record (the run log itself, as `nobodyEpisodesOf` does in `packages/domain/src/rules/whose-turn.ts:101`, is the existing pattern).

## 3. What this can destroy, hide or stall

A HIGH routed `ticket` merges unattended with no fixer attempt. Today a HIGH merges with an accepted `success` only after two failed fixer attempts. After this plan one reviewer judgement (kappa 0.63 between two routing readers, story "Slow findings") is enough. A merge cannot be undone, and the path that opens the ticket has one recorded run on this machine, and it failed. `[question-ticket-holds-pr]` must be answered before slice 4 starts; until then the safe default is that a HIGH routed `ticket` keeps today's behaviour (fixer first) and only adds the route line and the ticket's `Route:` line.

A `route-next-sprint` hold has no person's exit through a controller. The plan says the PR waits "until a person moves the head or decides". `plot-ask.mjs merge` refuses a head whose `plot/review` is not `success` as `review-not-passed` (`packages/domain/src/workflows/merge.ts:403-408`), and the hold writes no status. The person's exits are a new push or a merge outside every controller, and the second writes no `person` line, so the record this plan builds misses exactly the touch it exists to count. Add a person verb (board button and `plot-ask.mjs`, refusing `PLOT_UNATTENDED=1`) that ends the hold either way (accept with a written status, or send to the fixer), and have it write a `person` line.

Two new unattended starts have no switch. fleetd starts the `Idea command` (sonnet, `bypassPermissions`) and runs `admit` with no configuration key. This repository runs `Auto-design: false` and `Auto-verify: false`, and `auto-design.ts:515` reads `readSwitch(opts, 'autoDesign')` before it starts a design run. An operator who adopts the release on the Bitbucket/Jenkins repository gets new agent runs and sprint writes with no key to turn them off. Add an `Auto-admit` (or `Auto-plan-findings`) switch in `fleet-settings-store.ts` beside `Auto-design`, default `false`, and name it in the board's fleet controls.

The Idea pass names its result `Issue: #<ticket>`. On a repository whose `Tracker` is Jira, `trackerForIssues` opens a Jira issue and the ticket record's `id` is a key such as `PROJ-123`; `planOfIssue` normalises `#`-prefixed numbers. State that the plan writes the tracker's own key, and add one test with a non-numeric key.

`check-sprint-members.sh` verifies the cited item is a live member, but cannot verify the `same-sprint` route line, which is machine-local. A hand-written "admitted by the cycle" line citing a live member passes the gate. Say so in the plan rather than imply the gate covers the admission.

Noise is bounded. The run log adds one `route` line per finding that fleetd acts on and one `person` line per person act, against 3,508 `merge` lines already present. The `nobody` notification for `route-next-sprint` is deduplicated per branch, head and cause by `nobodyEpisodesOf`. The new hold reason reaches the Delivery tab as `no-actor`, which is visible and named.

## 4. The story's goal and decisions

The plan follows `[decision-route-record]`, `[decision-fixer-trigger]`, `[decision-admission-sprint-item]` and `[decision-routes-first]`, and names its two divergences (the reviewer does not read the plan; the ticket is accepted rather than held).

As written, the plan does not remove the person touch it targets. `Plan PRs: required` means a person merges the plan PR of every plan the Idea pass writes, before `admit` can run (`[question-who-approves-the-ticket-plan]`). The touch moves from "approve the sprint scope change" to "approve the ticket's plan", and adds a touch for every next-sprint hold. Admission (slices 9 and 10) delivers its value only once that question is answered. Either answer it before slice 8 starts, or mark slices 8 to 10 as waiting on it and measure the route record (slices 1 to 7) first, which the story's "Placement" also asks for.

## 5. What to add before the slices start

Add a route-line writer for every verdict fleetd reads, MEDIUM included, written once per head.

Decide `[question-ticket-holds-pr]`; until decided, keep the fixer-first path for a HIGH routed `ticket`.

Add a person verb that ends a `route-next-sprint` hold and writes a `person` line.

Add an `Auto-*` switch, default off, for the Idea pass and the admission pass.

Amend the run-log port TSDoc and CLAUDE.md to name the `route` line as an input of admission and of the Idea pass, or move that input to its own record.

Name where "logged once" is kept, the reviewer-to-log route mapping, the fate of `drop`, and the tracker-key spelling for Jira.

Decide `[question-who-approves-the-ticket-plan]` or mark slices 8 to 10 as waiting on it.
