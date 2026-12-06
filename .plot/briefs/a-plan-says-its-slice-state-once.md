## Implementation brief — the-board-fits-a-phone-screen (slice: Said once)

- **Plan (canonical):** `docs/plans/2026-12-06-the-board-fits-a-phone-screen.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3953 merged
- **Branch:** `bug/a-plan-says-its-slice-state-once` (base: `main`)
- **Ends as:** one PR to `main`, linked to issue #3951
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

This is the fifth slice of six. It waits on `bug/a-branch-name-truncates-at-phone-width` (PR #3961) in heading order, and `bug/story-lanes-stack-at-phone-width` waits on this one. Slices 1 and 2 already created `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts` and the catalogue scenario `the-board-at-phone-width`. This slice does not need them: its browser case goes into an existing file.

### What to build

On the Delivery tab, the plan `plot-runs-as-typescript-on-node-26` (a Draft plan with six slices) shows "plan not approved yet — still in review" on five of its six slice rows and "6 slices wait" on all six. Nothing decides that a line every slice shares belongs to the plan head. Two sources produce the repeated lines:

- The note: `DRAFT_PLAN_NOTE` (`contract/schema.ts:1944`), written by the server on every slice row of a Draft or Design plan (`server/fleet.ts:5163`, `:5371`) and rendered per slice as `data-row-note` (`packages/board/src/app/lib/agent-rows/rows.tsx:1380-1390`).
- The consequence: `slicesWait` (`packages/domain/src/rules/delivery-row-form.ts:290`), a count of the plan's slices, which `youRowCells` puts on every You row and `youLead` (`packages/board/src/app/components/AgentList.tsx:1387`) attaches to every slice item.

Build the rule `planHeadLines` in `packages/domain/src/rules/plan-head-lines.ts` (arrow function, factual TSDoc):

- Input: per slice row of one plan block, its note and its You consequence, each `string | null`.
- Output: `{ head: string[]; rows: { note: string | null; consequence: string | null }[] }`, with `rows` in the input's order.
- A line whose text appears on two or more slice rows moves to `head` once and leaves those rows. A line on one row only stays on that row. A block with one slice row moves nothing.
- In the measured block, "plan not approved yet — still in review" and "6 slices wait" go to the head. "the plan needs approving first" and "slice not cut" stay on the `Type, by group` row.

Then render the answer and decide nothing in the component: `sliceBody` (`AgentList.tsx:1596`) passes each slice row its kept note and consequence, and the You section's plan head row shows `head`. Export the rule from the domain package the way its sibling rules are exported. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The decision is a domain rule, not a component filter** (`[decision-said-once]`). A dedupe computed in `.tsx` can be tested only by rendering it, and this repo's rule is that every rendered state is a domain property. The unit test asserts the rule; one browser case asserts it is seen.

**Two different lines of one kind that each repeat: neither moves** (`[decision-two-repeated-lines]`). Where two different notes each appear on two or more slice rows, the head cannot say which slices each belongs to, and a reader who sees two notes on the plan row cannot tell which slice waits for what. Each row keeps its own. The other kind still moves on its own terms: a consequence that repeats moves even where the notes do not. No block on the live board had this shape on 2026-12-06; a unit test holds it so the behaviour is not left to chance.

**The verb and the `⋯` menu stay on every slice row.** `Interrogate ›` and the menu are controls, and controls always show. Only text lines move. A disabled control's reason is a control's reason and does not move either.

**Planning and Discovery cards are not touched** (`[decision-a-card-says-its-own-facts]`). A card there is read, filtered and opened alone, and no head row above it carries a line for it. `planHeadLines` applies to Delivery plan blocks only. Do not remove a state pill, `unassigned`, a control or a release line from any card.

**Equality is text equality.** Compare the lines as the strings the rows would render. Do not normalise case, strip digits or match on a prefix: "6 slices wait" and "5 slices wait" are different lines, and merging them would put a wrong count on the head.

**Absent is not false.** A `null` note or consequence means the row has none; it is not a line, it never counts toward "two or more", and the output keeps it `null`. A `youLead` that reads no slice count keeps its own fallback ("the slices wait"), and that text then repeats and moves like any other.

**Why the existing test missed it.** `a-draft-plans-slices-nest-under-its-plan-row.browser.test.ts` asserts the nesting and none of its scenarios counts how often a line appears. A new assertion must fail on `main` before the change: run it and see it red first.

### Done when

The plan's slice line is the specification. Failing first, in this order:

1. `packages/domain/test/plan-head-lines.test.ts` with four cases: the measured six-slice block (head holds the two shared lines, the `Type, by group` row keeps its two own lines), a one-slice block (nothing moves), a block with no shared line (nothing moves), a block where two different notes each repeat (neither moves, a repeated consequence still does).
2. One case added to `packages/board/test/integration/a-draft-plans-slices-nest-under-its-plan-row.browser.test.ts`: a Draft plan block shows "still in review" and "slices wait" once each. Use a block with several slices; a scenario with one slice passes on `main` for the wrong reason. If no existing scenario holds a Draft plan with at least three slices in You, add one slice-owned scenario for this file and do not change `every-delivery-section` or `a-whole-small-estate`, whose row counts other tests assert.

Assertions that exist because a naive implementation would pass without them:

- **Count of one, not count of zero.** Assert the head line is present exactly once, not only that the slice rows lack it. Removing the line everywhere passes the second check alone.
- **Each slice row still carries its verb.** Assert every slice row in the block has its `Interrogate` verb after the change, so a fix that drops the lead instead of the text fails.
- **The unshared line stays.** Assert the row with its own note still shows it, so a fix that blanks every note fails.

Plus:

- A `.changeset/*.md` for `@plot-pm/board` at `patch`, description first, no `bumps:` block (no skill changes). Domain-package changes ride the same changeset.
- Board rendering gate: the board artifact is rebuilt by CI on `main`. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh` refuses it).
- New code in `packages/domain/**` is arrow functions, not declarations, with factual TSDoc: what the rule does, its parameters, what it returns. The reasoning belongs in the commit message, not the comment. Any function you write in `AgentList.tsx` or a test is an arrow too.
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work is still moving). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/plan-head-lines.ts`, its export and test, `sliceBody` and the You plan head in `packages/board/src/app/components/AgentList.tsx`, and the browser case named above. Other branches of this plan, read from the plan's Slices section:

- `bug/a-release-plan-row-takes-two-lines` (#3960) edits `AgentList.tsx:1897` and `ReleasePlanParts.tsx` — a different region of `AgentList.tsx`. Rebase over it; do not resolve a conflict by taking one side whole.
- `bug/a-branch-name-truncates-at-phone-width` (#3961) edits `TupleRow.tsx`.
- `bug/story-lanes-stack-at-phone-width` edits `StoriesTab.tsx` and `Card.tsx`.

Do not edit the server's `DRAFT_PLAN_NOTE` writes (`fleet.ts`) or the note's wording: the server keeps writing the note on every slice row, and the board decides what shows where. If you find something the plan did not anticipate, report it rather than improvising outside scope.
