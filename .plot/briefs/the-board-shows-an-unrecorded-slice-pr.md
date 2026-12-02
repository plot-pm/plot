## Implementation brief — an-open-slice-pr-shows-on-the-board (slice: Board)

- **Plan (canonical):** `docs/plans/2026-12-02-an-open-slice-pr-shows-on-the-board.md` on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/the-board-shows-an-unrecorded-slice-pr` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

The plan's first slice. It waits on nothing. The second slice, `bug/opening-a-slice-pr-records-it`, waits on `feature/a-slice-record-lands-in-the-planning-repository` and does not wait on this one. This slice touches no shell and no skill text.

### What to build

The board shows an open pull request whose head is a slice branch, on that slice and on its plan card, where the plan names no PR for the slice. Issue #3836, verified 2026-12-02: no adopting repository records `→ #N` while the PR is open, because `skills/plot/templates/worker-prompt.md:15` stops at `plot-open-pr.sh`. The board builds a card's `prs` from `meta.prs` only (`packages/board/src/server/board.ts:3048`), so an open slice PR with no `→ #N` is invisible on the card although the PR store already holds its row, keyed by head (`prsByHead`, applied at `packages/board/src/server/fleet.ts:3384`).

Build `unrecordedSlicePrs` in `packages/domain/src/rules/`: a function that takes the plan's slice branches, the PR numbers the plan already names per slice, and the PR index's rows (`PrIndexRow`: `number`, `head`, `state`, `draft`, `url`). It answers, per slice that names no PR, the OPEN row whose `head` equals the slice's branch, as `{branch, number, url, recorded: false}`. Then:

- put the answer on the card's facts (`planCardFacts` in `rules/plan-card-facts.ts` reads `PlanSliceBranch`, which already pairs `branch` with `pr: number | null`) and on the slice row (`packages/board/src/app/lib/agent-rows/slice-reading.ts` and `rows.tsx`);
- render the words *not recorded in the plan* from the domain property. The component decides nothing.

The plan is canonical. This is orientation.

### The decisions the plan settles — do not re-derive them

**The rule reads OPEN rows only and never answers "no PR".** A missing row, a MERGED row and a CLOSED row each answer nothing, and the display stays as it is today. *The index never says no* (CLAUDE.md, *A Decision Reads The Index*): a missing row in a `complete: false` store is not proof that no PR exists. The rule supplies `a PR is open` and never `no PR is open`. A test must hold the MERGED and CLOSED cases, because a naive filter on `head` alone passes every positive test and shows a merged PR as unrecorded.

**Join by head and not by title or number.** A slice names no number, so the branch name is the only key. `prsByHead` exists because `prsByNumber` drops finished PRs and a head join keeps them; for this rule the OPEN filter in the domain does the dropping, so the rule stays correct against either map.

**A recorded PR wins.** A slice whose line ends in `→ #N` answers the recorded PR only, with `recorded: true`. The unrecorded reading never appears beside it. A second open PR on the same head with a different number is not shown as a second unrecorded PR.

**Scope is every slice of every plan the board renders** (open question `question-unrecorded-scope`, recommended answer: every slice). A Delivered plan with an open PR is also a case the operator must see, so the rule does not filter on the plan's phase.

**Never record from the board.** The board only displays. Writing `→ #N` is the second slice's job (`plot-open-pr.sh` through `plot-record-pr.mjs`). Do not add a write path here.

**Rules carried over:** a card's PR display defaults to `unknown`, never to an answer, where no PR map has arrived (`board.ts:3036-3040`). Absent is not false. A view state that cannot be asserted without a browser is a domain property not yet extracted.

### Done when

The plan's slice `tests:` comment is the specification:

- a slice with no `→ #N` and an OPEN row on its branch answers that PR with `recorded: false`;
- a slice with `→ #N` answers the recorded PR only;
- a MERGED row answers nothing, and so does a CLOSED row;
- no row answers nothing;
- a board unit test renders the *not recorded in the plan* words from the domain property.

Assertions that exist because a naive implementation passes without them:

- **MERGED and CLOSED rows on the slice's head** catch a head-only filter.
- **A recorded slice plus a second OPEN row on the same head** catches a rule that lists every open row instead of answering per slice.
- **A draft OPEN row** is still an open PR and shows; the test pins that, so the draft flag cannot silently hide it.

Plus: the plan declares `Board impact: yes`, and the plan format does not change. A card's wire shape gains a field, so `packages/board/src/contract/schema.ts` gets the field as `.optional()` (absent means *the board did not find out*), and a server older than the client must still parse. Add a changeset (package `@plot-pm/board`, description first, `bumps:` block last, `plan:` line inside the block). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file. If it needs one, stop and report.

New functions are arrows, in the domain and in any test helper. TSDoc states what the export does, takes, returns and how it fails, and carries no history. Name the actor a slice, never a wave.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR with `skills/plot/scripts/plot-open-pr.sh` and never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line under `## Slices` in the plan. The PR body carries `Fixes #3836` only if the second slice is also merged; otherwise it says `Part of #3836`.

### Scope guard

This branch owns `packages/domain/src/rules/` (the new rule, its test, `plan-card-facts.ts`), `packages/board/src/contract/schema.ts`, `packages/board/src/server/board.ts` (the card's PR join), `packages/board/src/app/lib/agent-rows/` and `packages/board/src/app/components/Card.tsx` (the wording), their unit tests, and one changeset.

Other branches in flight, from the plan and its Issue: `bug/opening-a-slice-pr-records-it` (this plan's second slice) owns `skills/plot/scripts/plot-open-pr.sh`, `record-pr.ts`, the skill text and the shipped worker prompts, so leave those alone. PR #3834 (`feature/a-slice-record-lands-in-the-planning-repository`, open) edits `packages/board/src/server/entry/record-pr.ts` and `rules/slice-pr.ts`; this slice must not touch either, which keeps the two free of a merge collision. Verify the actual overlap with `plot-pulse` or `gh pr list` before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
