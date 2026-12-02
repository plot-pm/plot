## Implementation brief — the-delivery-tab-names-the-branch-an-agent-works-on (slice: Names)

- **Plan (canonical):** docs/plans/2026-12-02-the-delivery-tab-names-the-branch-an-agent-works-on.md on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/the-delivery-tab-keeps-a-branch-names-end` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the repo's PR review (`Review: pr`)

This slice sits below `Placement` (`bug/a-running-slice-worker-is-being-built`, → #3844) in heading order, so it starts after that slice has merged. The two slices touch different files: Placement edits `delivery-placement.ts`, `delivery-readings.ts` and `delivery-work-columns.ts`; this slice edits the cell and layout code named below.

### What to build

Issue #3839: the Delivery tab cuts the END of a branch name, the part that tells two agents apart. The Fleet agent row uses the grid `minmax(0,1.2fr)_5rem_minmax(0,1.5fr)_…` (`packages/board/src/app/components/FleetAgentRow.tsx:63`). Agent gets 1.2 parts for an 8-character session id, and Acting on gets 1.5 parts for a plan, a slice heading and a branch. Acting on, its branch line and its plan line use `.delivery-truncate` (`delivery.css:203`), which cuts at the end. Measured on 2026-12-02: `infra/base-without-probe` rendered as `infr… ithout-probe` and `feature/start-refusal-exit` as `feat… refusal-exit`. The Work items table clips its branch chip at both ends with no ellipsis (`358 | ardize-por`).

Build four things:

1. **`elideMiddle(name, max)` in `packages/domain/src/rules/`**, exported from the package index. It returns the name unchanged where it fits in `max`. Otherwise it keeps the prefix up to and including the first `/` where that prefix fits, then `…`, then the end of the name, for a total of `max` characters. A name with no slash keeps its start and end. Write it as an arrow function (`export const elideMiddle = (…) => …`) with a factual TSDoc block.
2. **The Fleet row renders the elided name** for the branch line and the plan line, and sets the full name as `title`. The Acting on cell is built by `agentRowCells` in `packages/domain/src/rules/delivery-row-form.ts:733`; the elision is a view property, so decide it there (a cell value plus its full text), not in `.tsx`. Keep `RowCell` links working: the link target stays the full branch.
3. **The Fleet grid** gives Agent a fixed `9rem` and Acting on `minmax(0,2fr)`. Keep the width budget per column as a constant beside the grid and derive `max` from it.
4. **The Work items Item column** gets a minimum width for the branch chip and the plan name, and the chip elides through `elideMiddle` with the full name as `title`. The Work items cells come from `workItemCells`, rendered in `AgentList.tsx` near line 1363. Find the chip's render site before you edit; the plan names no file for it.

### Decisions the plan settles — do not re-derive them

- **Elide in the middle, do not wrap.** A wrapped Acting on changes every row's height in a table read at a glance. The plan's `[question-wrap-or-elide]` recommends elide with the full name as tooltip.
- **The helper lives in the domain.** No middle-elide helper exists anywhere in `packages/` (searched `elideMiddle` and the like on `origin/main`: zero hits). A view state that cannot be asserted without a browser is a domain property that is not extracted yet (CLAUDE.md, *Every rendered state is a domain property*).
- **Keep the prefix up to the first `/`.** The prefix (`infra/`, `feature/`, `bug/`) names the kind of work, and the end names the work. Cutting at the end loses the end, which is the defect.
- **Do not touch `agentGroup`.** Open PR #3833 (`bug/a-stopped-desk-is-not-a-free-agent`) changes it. This slice changes names and widths only.
- **Do not widen scope into placement.** `agent unread`, the running-worker join and `branch: ''` rows belong to the Placement slice.
- **Not a gate:** no new `delivery-truncate` removal. The class still serves cells that cut at the end by design (Doing now); change only the cells this plan names.

### Done when

The plan's slice `tests:` list is the specification: domain tests for `elideMiddle`, and board unit tests for the Fleet row and the Work items chip. Lift these assertions, which a naive implementation passes without:

- **`infra/base-without-probe` at `max` 18 keeps `infra/` and the end** (`infra/…hout-probe` shape, 18 characters). It catches an implementation that elides from the end, which is the reported defect.
- **A name that fits is returned unchanged**, including at `max` equal to its length. It catches an off-by-one that adds `…` to a name that fits.
- **A name with no slash keeps its end.** It catches a prefix search that returns an empty or whole prefix.
- **A prefix longer than `max` still returns at most `max` characters and keeps the end.** It catches a `feature/long-slice-name`-style prefix that eats the whole budget.
- **The Fleet row sets the FULL branch as `title` and as the link target**, not the elided text. It catches a tooltip that repeats the cut name.
- **The Work items chip renders the elided name with the full name as `title`.** It catches a CSS-only fix that clips at both ends with no ellipsis, as measured.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not in play; if that changes, growth in shipped shell is paid for in the same change. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `plan:` line inside the comment block). Do not commit the rebuilt board bundle; `scripts/check-no-bundle-diff.sh` refuses it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), never `gh pr create`. When it is open, append `→ #<number>` to this branch's line under `### Names` in the plan's `## Slices`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/` (the new `elideMiddle` rule, its test, and the cell change in `delivery-row-form.ts`), `packages/domain/src/index.ts` (the export), `packages/board/src/app/components/FleetAgentRow.tsx`, the Work items chip site in `AgentList.tsx`, `packages/board/src/app/styles/delivery.css`, their tests, and one changeset.

Other branches in flight, read from the plan and the open PR list at dispatch: `bug/a-running-slice-worker-is-being-built` (Placement slice, same plan) owns `delivery-placement.ts`, `delivery-readings.ts` and `delivery-work-columns.ts`. PR #3833 owns `agentGroup`. Neither overlaps this slice's files, except that `AgentList.tsx` is large and shared, so rebase on `origin/main` before you push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
