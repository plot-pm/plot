## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Sprint close findings)

- **Plan (canonical):** docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/sprint-close-writes-findings` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `plot/review` on the PR, per the plan's `Review: pr`

This is the last slice of the plan. Its three `waits:` prerequisites are merged: `feature/fixer-reroutes` (#4076), `feature/person-run-log-lines` (#4056) and `feature/person-lines-for-desk-acts` (#4062). `feature/route-run-log-steps` (#4053), `feature/route-decide` (#4069) and `feature/fleetd-acts-on-routes` (#4074) are merged too, so every line and record this slice reads exists on `main`.

### What to build

The sprint close records nothing about findings. Of 543 finding tickets opened in one sprint, 203 closed in the same sprint and only 11 appear in a sprint file (story `feature-shapes`, "Sprint-goal data"). The route lines, the `person` lines, the attempt records, the ticket records and the route-decision records now exist, but they sit on one machine and no sprint file names them. Build `sprintFindings`, a domain rule that takes readings as values and returns the two sections, and a bundle that gathers the readings and writes them into the sprint file at close.

1. **`sprintFindings` (new, `packages/domain/src/rules/sprint-findings.ts`).** Arrow function, factual TSDoc, no import of a port or an adapter. Input: the run-log lines inside the sprint's dates (`route`, `fixer-start`, `fixer-end`, `ticket-open`, `person`), the ticket records, the route-decision records, the verdict files of the sprint's PRs, one `issueListClosed` answer, the plan slugs the sprint names, and the machine name. Output: the rows and the Markdown for `## Findings` and `### Person touches`. Decode lines with `routeOutcome` and `personOutcome` (`rules/route-outcome.ts`, `rules/person-outcome.ts`); read verdicts with `reviewRoutes` (`rules/review-verdict.ts`) and `headRoute` (`rules/head-route.ts`). Do not parse outcome text a second way.
2. **The result per finding key** follows `[decision-routes-count]` in the plan, first match wins: `fixed`, `deferred` (HIGH), `ticketed` (HIGH), `dropped` (MEDIUM or LOW), `open` (HIGH), `recorded` (MEDIUM or LOW), `unrouted`. The plan's slice test list is the specification for each case; implement the rules in that order and let the tests pin them.
3. **The rows.** One row per HIGH and MEDIUM key (PR, key, head, severity, route, reason, result). One row per PR for its LOW findings (PR, LOW count, count per route, count per result). One row per `unrouted` head. The shares per severity. A `by fixer` line on the key's last head replaces the reviewer's route in the route column, and the key keeps one row across heads.
4. **The cut-over label** per `[decision-rollout-cut-over]`: where any verdict the close reads has no `Routes:` line, head the shares "before cut-over: <n> of <m> verdicts carry no Routes: line". A finding reviewed before the reviewer slice reads `unrouted`, never `open`, `recorded` or a counted result.
5. **`### Person touches`.** One row per `person` line inside the dates, headed "acts a controller sees". The section names the machine and the number of run-log lines it read. A close on a machine with no run log writes the section with the line `no run log on this machine` and no rows.
6. **The sprint parser reads past both sections.** `## Findings` and its `### Person touches` must add no item to the sprint (`itemsFrom` and `sprintFrom` in `packages/domain/src/entities/sprint.ts`, `rules/sprint-membership.ts`). A table cell that holds a `[slug]`-shaped token or a checkbox-shaped line is the way this fails; the test in `sprint-membership.test.ts` is the guard.

### Where the plan's wording does not fit the code — read before you start

The plan says "the `close` move of `plot-sprint-transition.mjs` reads the run log …". It cannot, as written. Measured on `main`: `packages/board/src/server/entry/sprint-transition.ts` takes the sprint on stdin, spawns nothing and reads nothing, and its header says why (the domain reaches no filesystem; the shell owns I/O). The close is the `/plot-sprint close` skill's step 4: `plot-sprint-state.sh <slug> Closed --on <date>`, then `git add -A docs/sprints` and the commit. `plot-sprint-state.sh` writes only the `State:` and `Actual End:` lines.

So do not put file reads into `sprint-transition.ts` and do not grow `plot-sprint-state.sh`. `scripts/check-shell-lines.sh` refuses shell growth with no override. Add a separate bundle entry (for example `plot-sprint-findings.mjs`, source under `packages/board/src/server/entry/`) that gathers the readings through the existing adapters and writes the two sections into the sprint file:

- run log: `runLogFile({ cwd })` (`adapters/run-log/run-log-file.ts`)
- ticket records: the `ticket-record` adapter
- route decisions and verdict files: `routeDecisionAt` and `reviewVerdictFilesAt` (`adapters/route-decision/route-decision-file.ts`)
- closed tickets: the tracker's `issueListClosed(since, limit)`

Add one step to `skills/plot-sprint/SKILL.md` between steps 3 and 4 of the close that runs this bundle, and update the skill's Model Guidance table (step is Small: it runs a command). The plan's board test `packages/board/test/unit/sprint-transition.test.ts` names the wrong file for this behaviour; put the close-with-a-run-log-fixture test beside the new entry and keep the plan's assertion (the closed file carries the Findings section and one Person touches row headed "acts a controller sees"). Say in the PR body that the plan named the transition bundle and the writer lives in a sibling bundle, with the measurement above.

### Decisions the plan settles — do not re-derive them

- **The result is the action taken, not the route.** A finding the fixer fixed reads `fixed` whatever the reviewer routed. `fixed` needs a fixer attempt that started on a head raising the key, with the key listed in the fixer prompt, that pushed a commit, and no later reviewed head of the PR inside the sprint raising the key. A finding the slice's own agent fixed reads by its route instead (`[decision-measure-divergences]`, third divergence).
- **A MEDIUM or LOW routed `ticket` or `next-sprint` reads `recorded`, never `ticketed` or `deferred`.** No ticket opens for it in this plan and nothing holds it. The test "F2 MEDIUM routed ticket beside a covering HIGH ticket gives recorded, not ticketed" is the case a naive join on the PR's ticket passes the wrong way.
- **LOW is one row per PR.** This machine holds 755 verdict files whose `Findings:` lines sum to 42 HIGH, 605 MEDIUM and 1,465 LOW; one row per LOW would put about 460 rows into one week's tracked file.
- **Shares are per severity.** Many LOW drops must not hide the HIGH and MEDIUM shares. `fixed`, `ticketed`, `deferred` and `dropped` count as routed; `open` and `unrouted` are the share without a route; `recorded` is its own share.
- **An unaskable closed listing gives every HIGH ticket `open` and names the answer.** Bitbucket states no closing date, so it never gives `ticketed`. Read `unaskable` and `failed` apart from an empty list: an empty list is a fact, the others are not (absent is not false).
- **A key with no reviewer line in the run log reads its route from the verdict file.** fleetd writes lines for open PRs and PRs merged in the last 24 hours only; a PR merged earlier gets its rows from the verdict-file read.
- **A PR of a plan the sprint does not name gives none, and a line outside the sprint's dates gives none.**
- **`### Person touches` is "acts a controller sees", and the heading says so.** `release-approve`, `release-finish`, `repair-pr`, a manual `dispatch` and the plan lifecycle moves write no `person` line, so no reader may take the list for every touch.
- **The count can rise after rollout.** A HIGH routed `next-sprint` waits for a person, and `continue`, `restart`, `amend` and the hold writes are visible for the first time. A higher first number is the record, not a regression. Do not tune the rule to hide it.
- **The sprint file is tracked and the run log is machine-local.** The section names the machine and the line count so a reader sees what was read.

### Open question — settle it with a person before you build the writer

The plan lists `[question-close-on-one-machine]` as open, and this slice's own line says it "waits on" it: a close on a machine that did not run fleetd writes an empty `## Findings`. The alternatives are to refuse the close there, or to have fleetd write the route lines to a tracked place during the sprint. The plan's `[decision-sprint-close-writes-findings]` already states the behaviour to build if nobody changes it: write the section with `no run log on this machine` and no rows. Build the pure rule (`sprintFindings`) and its tests first, since neither depends on the answer. Before you wire the close, check the plan on `main` for the question marked `[x]`. If it is still `[ ]`, write a `PLOT-BLOCKED` marker that names the question and the two alternatives, and stop. Do not pick one.

### Done when

The plan's slice `tests:` list is the specification: `packages/domain/test/sprint-findings.test.ts` (new), the close-with-a-run-log-fixture test, and `packages/domain/test/sprint-membership.test.ts`. Each fails before the change. The assertions that exist because a naive implementation passes without them:

- "F1 raised on two heads gives one row" catches a per-head row where the key is the row.
- "F1 HIGH routed fixer with a by fixer line same-sprint on the same head shows route same-sprint and one row" catches a route column that keeps the reviewer's route and a second row for the reroute.
- "a verdict with no Routes: line gives one unrouted row and the 'before cut-over: 1 of 1' label" and "a sprint whose verdicts all carry Routes: lines has no label" catch a label that is always on or always off.
- "an unaskable closed listing gives every HIGH ticket open and names the answer" catches `unaskable` read as an empty list, which would read as `open` silently.
- "a PR with 30 LOW findings gives one LOW row with its counts" catches a row per finding.
- "a line outside the dates gives none" and "a PR of a plan the sprint does not name gives none" catch a join over the whole run log.
- "a sprint file with a Findings table yields no extra item" catches the parser reading a table row as a commitment.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. Add a changeset (description first, `bumps:` block last) that bumps `plot-sprint` and `plot`, and the bundle appears in `packages/board/dist` through CI, not through your diff (`scripts/check-no-bundle-diff.sh`). `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file; if one grows, remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

Update the docs the plan names: `skills/plot-sprint/SKILL.md` (the close step, the two sections, the results, the shares per severity, the cut-over label), `skills/plot/scripts/README.md` (a row for the new bundle; `scripts/check-helper-table.sh` is the gate) and the TSDoc of the `RunLog` port if it names readers (the sprint close is one).

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists. A new function you write is an arrow.

### Scope guard

This branch owns: `packages/domain/src/rules/sprint-findings.ts` and its test, the new bundle entry and its test under `packages/board/`, the sprint parser tests, `skills/plot-sprint/`, the helper-table row and the changeset. It reads, and does not change, `route-outcome.ts`, `person-outcome.ts`, `review-verdict.ts`, `head-route.ts`, the run-log port and the ticket-record and route-decision adapters.

Other branches in flight at dispatch: `feature/a-sprint-ticket-joins-its-sprint`'s plan (`a-sprint-ticket-joins-its-sprint`) has its brief booked and waits on three slices of this plan; it adds a same-sprint ticket's plan to the running sprint file, so expect it to touch the sprint file writers (`sprint-ticket-write.ts`, `sprint-ticket-record.ts`) and the sprint's `## Notes`. Keep this slice out of those two files; put the new section writer beside them. `a-finding-gets-a-route-inside-its-sprint` has no other open slice.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
