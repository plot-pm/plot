## Implementation brief — a-finding-gets-a-route-inside-its-sprint (slice: Reviewer routes)

- **Plan (canonical):** `docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4042 merged
- **Branch:** `feature/reviewer-routes-findings` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the `plot/review` status, as for every slice of this repository

No slice waits on this one except `feature/high-arm-reads-routes`, which reads `reviewRoutes` and `headRoute`. This slice waits on nothing. It changes no arm and no fleetd pass: nothing reads a route until `feature/high-arm-reads-routes` and `feature/fleetd-acts-on-routes` land, so a route the reviewer writes here only has to be asked for, parsed and refused correctly.

### What to build

Today the reviewer's verdict is a list of findings and one `Findings: HIGH <n>, MEDIUM <n>, LOW <n>` line. No finding has a key, no finding has a route, and the reviewer never sees the slice's intent: `reviewRequestBlock` (`packages/domain/src/rules/review-verdict.ts:98`) names the PR, head, base, merge base, changed files and diff, and `review.ts` (`packages/board/src/server/entry/review.ts`, the `reviewRequestBlock({...})` call near line 497) passes nothing else. A route by the drift test needs the slice's `builds:` value and the plan's `Done when`, so the request must carry them.

Build four things, all in the domain except the wiring in `review.ts`:

1. **The request block takes slice context.** `ReviewRequest` gains an optional slice context: the branch, the slice's `builds:` value and the plan's `Done when` text, plus the previous verdict's keyed finding lines. `reviewRequestBlock` writes them when present, adds the key instruction (each finding line starts with `F<n>` and its severity, reuse the key of a finding the previous verdict raised again, number new findings above the highest key the PR has used, start at `F1` with no previous verdict), and the route instruction (each finding line ends `Route: fixer|ticket|next-sprint|drop — <reason>`; the verdict ends with the `Routes:` line beside the `Findings:` line, in the plan's shape `Routes: HIGH fixer <n> ticket <n> next-sprint <n>; MEDIUM fixer <n> ticket <n> next-sprint <n> drop <n>; LOW fixer <n> ticket <n> next-sprint <n> drop <n>`). A PR whose branch no plan names gets the block without the slice lines and the instruction that every HIGH is routed `ticket` or `next-sprint`. A plan with no `Done when` gives the `builds:` value alone (380 of 850 plans carry one).
2. **`reviewRoutes(text)`** reads the keys, the per-finding routes and the `Routes:` line. It answers per-finding routes, or `refused` with a named reason, or `unrouted` for a verdict with no `Routes:` line. It refuses: per-finding routes that do not sum to the `Routes:` line or to the `Findings:` counts, a HIGH routed `drop`, a `drop` with no reason, a repeated key. A refused verdict reads `unrouted` everywhere it is read (that is the later slices' concern; this slice only names the two answers apart).
3. **`headRoute`** gives one route per head over the HIGH findings: `next-sprint` where any HIGH is routed `next-sprint`, else `ticket` where any HIGH is routed `ticket`, else `fixer`; a refused or absent verdict answers `unrouted`. It goes in its own rule file, `packages/domain/src/rules/head-route.ts`, with its own test file.
4. **`review.ts` wiring.** Read the plan through the existing `planForBranch` readers (`packages/board/src/server/entry/plan-for-branch.ts`, built over `packages/domain/src/rules/plan-for-branch.ts:59`) on the PR's head branch, take the slice's `builds:` and the `Done when`, and read the PR's previous verdict file (`<pr>-*.md` in the reviews directory, the newest other than the current head's by modification time) for its keyed finding lines. Pass both into `reviewRequestBlock`.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The verdict format keeps `Findings:` as it is.** `reviewVerdict` keeps reading exactly one `Findings:` line and nothing else. Do not fold the route parse into it: `review.ts` (`:538`, `:578`), `review-carry.ts:55`, `review-issue.ts:122` and `auto-ticket.ts:95` all call it, and the `plot/review` status stays binary. `reviewRoutes` is a second reader of the same text. A verdict that `reviewRoutes` refuses still counts through `reviewVerdict` exactly as today, so `plot/review` does not change.
- **Routes bind to the head whose verdict wrote them.** Nothing in this slice reads a route of one head to decide for another. Do not cache a route across heads.
- **The reviewer's `ticket` is not a ticket yet.** A HIGH routed `ticket` starts the fixer first (`[decision-ticket-route-is-fixer-first]`), settled because the ticket path ran once on this machine and failed (one `ticket-open` line in 7,398, `failed: tracker-unaskable`). Do not make the reviewer prompt promise a ticket.
- **A key matches a finding across heads of one PR and means nothing across PRs.** Whether a finding on a new head is the same finding is the reviewer's judgement; a wrong match merges two rows or splits one and moves no lifecycle state. Do not build a matcher in code.
- **The `drop` route is for MEDIUM and LOW only.** A HIGH routed `drop` refuses the whole verdict. The `Routes:` line carries a `drop` column for MEDIUM and LOW and none for HIGH; the plan still has an open question (`[question-routes-line-shape]`) on whether the maintainer wants per-severity counts. Build the shape the plan states; do not change it.
- **Carried reviews.** `carriedReview` (`packages/domain/src/rules/review-carry.ts:50`) reuses a prior verdict text where the change equals the one reviewed. A carried verdict written before this slice carries no `Routes:` line and reads `unrouted`. Do not rewrite the carried text and do not re-run the reviewer to add routes.
- **Invariants this repository keeps re-learning:** absent is not false (a missing plan, `Done when` or previous verdict is a smaller block, never a refusal of the review); read the exit code, not the emptiness; the diff and prompt share one argument limit, so a longer block costs diff room. `REVIEW_PROMPT_RESERVE` is 32,768 bytes and the fixed block is documented as under 2,000. Measure the new fixed block and the slice lines, and raise the reserve's documented figures only if the measurement requires it.

### Done when

The plan's slice tests are the specification (`## Slices › Reviewer routes`). Lift these, which a naive implementation would pass without:

- `reviewRequestBlock` with no slice context equals today's block except for the key and route instructions: catches a change that drops the unrouted-branch fallback.
- `reviewRoutes` over a `Routes:` line that sums right but disagrees with the per-finding routes answers `refused`: catches a parser that trusts only the summary line.
- A `drop` with an empty reason, and a `drop` whose reason is only whitespace, both answer `refused`.
- Two findings keyed `F2` answer `refused` even where their routes differ.
- A verdict with no `Routes:` line answers `unrouted`, not `refused`: the two are different answers that the later slices write as different lines (`no-routes-line` and `routes-refused`).
- `reviewVerdict` over a verdict that carries a `Routes:` line still counts the findings: catches a regression of `plot/review`.
- The previous-verdict read ignores the current head's own file and a file of another PR.

Plus: add the `packages/domain/test/head-route.test.ts` file, extend `review-verdict.test.ts` and `packages/board/test/unit/review.test.ts`, update the reviewer charter text (`.claude/agents/reviewer.md`) and the TSDoc of `reviewRequestBlock`, and add a changeset (`'plot'` package, description first, `bumps:` block last). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `pnpm run test:e2e`. New functions are arrows. TSDoc states what an export does, not why it was chosen. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge; if that changes, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves); it records `→ #<number>` in the plan. Do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists. Before the PR, restore any generated board bundle from the merge base: a PR diff carries none.

### Scope guard

This branch owns `packages/domain/src/rules/review-verdict.ts`, the new `packages/domain/src/rules/head-route.ts`, `packages/board/src/server/entry/review.ts` (request wiring only), `.claude/agents/reviewer.md`, their tests, and the changeset. It does not touch `highArm`, `fixer-start.ts`, `whose-turn.ts`, `auto-fixer.ts`, `auto-ticket.ts`, the run-log schema or any person-line writer.

In flight beside it: `feature/route-run-log-steps` (#4053, `route` and `person` run-log steps), `feature/person-run-log-lines` (#4056) and `feature/person-lines-for-desk-acts` (#4062) touch the run-log and the controller entries, not these files. `feature/ticket-route-per-head` touches `ticket.ts` and the ticket record. `feature/high-arm-reads-routes` waits on this slice and imports `reviewRoutes` and `headRoute` — keep their signatures stable once pushed, and name them exactly so.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
