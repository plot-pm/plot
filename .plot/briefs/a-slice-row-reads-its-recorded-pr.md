## Implementation brief — a-recorded-slice-pr-reaches-the-index-in-one-pass (slice: Board)

- **Plan (canonical):** docs/plans/2026-12-04-a-recorded-slice-pr-reaches-the-index-in-one-pass.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3880 merged
- **Branch:** `bug/a-slice-row-reads-its-recorded-pr` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plot-review gate on main)

The Fold slice (`feature/the-pr-pass-asks-a-recorded-pr`, PR #3886) merged 2026-12-04 and this slice waits on nothing. The two touch different readings: Fold puts the row into the index, this slice makes the board read the record before the row exists. This slice must not depend on Fold's output.

### What to build

A slice whose line records `→ #N` shows `no PR yet` on the Delivery row until the PR index holds a row for N. Measured 2026-12-03 (Bitbucket run, PR #77): the agent opened the PR at 15:27:10 and the screenshot at 15:28:10 shows `no PR yet`, although `plot-record-pr.mjs` had most likely pushed `→ #77` already. Two readings drop the record:

- The Delivery row's pill reads `no PR yet` where `facts.pr` is undefined (`packages/domain/src/rules/delivery-work-columns.ts`, `progressPills`). `facts.pr` comes from the payload row's `pr` (`packages/board/src/app/lib/agent-rows/delivery-row-facts.ts`, `itemRowFactsOf`), and the payload rows take their PR from the maps built from host answers.
- The plan card matches a recorded number to its slice only through the index's head: `recorded: meta.prs.filter((number) => prHeads.get(number) === branch)` at `packages/board/src/server/board.ts:3308`. A record with no index row matches no slice, so `unrecordedSlicePrs` (`packages/domain/src/rules/unrecorded-slice-prs.ts`) answers nothing.

The fix, in the domain first:

1. **`sliceRecordedPrs`**, a new domain reading: for each slice branch, the PR numbers its own slice line records (`branch.line` matched with `REFERENCE` from `rules/cross-repo-reference.ts`), counting only references that name this repository, with the same own-repository rule as `recordedPrNumbers` (`rules/recorded-slice-prs.ts`). Reuse that rule's matching; do not write a second regex. It differs in one respect: `recordedPrNumbers` returns a flat set per repository and drops the branch, and this reading keeps the branch.
2. **`unrecordedSlicePrs` answers a recorded number from the slice line.** `recorded` for each slice comes from `sliceRecordedPrs` and no longer from `prHeads.get(number) === branch`. The URL is the index row's `url` where a row for that number exists, and the host's PR URL scheme otherwise. A slice with no record and no row answers nothing; a MERGED, CLOSED or missing row for an unrecorded slice still answers nothing (unchanged).
3. **The Delivery row's pill reads the domain property.** `PR #N recorded` where the slice line records a PR and the index row is missing, `PR open` where the row reads OPEN. `no PR yet` stays only where neither a record nor a row exists. Compute the wording in the domain (`progressPills` or the facts feeding it), not in `.tsx`: a view state that needs a browser to assert is a domain property not yet extracted.
4. **Wire the call sites** in `board.ts` (the `slicePrs` block) and the Delivery row facts so both read the new property. This costs no host request: the record is git state.

### Settled decisions — do not re-derive them

**The board reads the record, and the opener writes nothing.** The agent that opens the PR runs on a desk without the reader lock and cannot write the index; `foldPrIndex` has one caller, `pr-refresh.ts`. The record on the plan branch (since #3847) is the channel. Rejected: an opener-side index write (breaks `one-pr-index-writer`).

**A recorded number is not an index row.** The index never says `pr: 'none'` and the board must not read a missing row as no PR. A record that names N with no row shows `PR #N recorded`, not `PR open`: the record proves a PR was opened, not that it is still open. Only an OPEN row earns `PR open`.

**Do not add a host call.** The ask for a missing row belongs to the Fold slice (#3886). Measured cost of the targeted ask is 1 to 2 Bitbucket requests per slice PR; this slice adds none.

**Open question `[question-no-pr-yet-wording]` is decided in this slice.** Plan recommendation: keep `no PR yet` where the plan records no PR and the PR index reads complete; otherwise `PR unread`. Read the index's `complete` flag through what the delivery rows already carry. Where the board cannot say whether the index is complete, use `PR unread`. Say the choice in the PR body.

**Carried-over invariants:** absent is not false; read the exit code, not the emptiness; a field the payload does not state stays absent and its cell is `null`, never a default word; no hidden UI, so a control or pill shows disabled with its missing criterion instead of vanishing.

### Done when

The plan's slice `tests:` line is the specification. Assertions that exist because a naive implementation passes without them:

- A slice line with `→ #N` and **no index row** answers N with `recorded: true` and an empty URL or the host scheme URL. A naive implementation that keeps `prHeads.get(number) === branch` answers nothing here.
- A slice line with `→ #N` and an OPEN row answers the row's URL. This catches an implementation that drops the URL when it stops reading the head.
- A slice with no record and no row answers nothing. This catches a `no PR yet` that turns into a made-up number.
- A reference to another repository (`→ other/repo#N`) is not answered as this repository's PR. This catches a matcher that takes every `#N`.
- A PR recorded on a slice whose index row has a head on another branch still lands on the slice whose line records it. This catches a join that quietly keeps the head.
- The progress pill reads `PR #N recorded` from the domain property, asserted in a domain test; one board unit test renders it. Do not start a board server for this: 42 of 43 browser tests did.

Plus: a changeset (`.changeset/*.md`, package `@plot-pm/board`, description first and the `bumps:` block last, with a `plan:` line inside the block). Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Update the `no PR yet` fixtures named by `git grep "no PR yet"`: `mock-fleet.ts`, `tuple-row.test.ts`, `delivery-tab-sections.browser.test.ts`, `delivery-work-columns.test.ts`.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally.

New functions are arrows (`export const f = (…) => …`); a TSDoc block states what an export does, takes, returns and how it fails, and carries no history. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Where a project board is configured, the PR is set to Ready when it appears.

### Scope guard

This branch owns: `packages/domain/src/rules/unrecorded-slice-prs.ts`, a new `sliceRecordedPrs` rule beside it, `packages/domain/src/rules/delivery-work-columns.ts`, `packages/board/src/server/board.ts` (the `slicePrs` block only), `packages/board/src/app/lib/agent-rows/delivery-row-facts.ts`, the matching tests and fixtures, and one changeset.

In flight: no other slice of this plan runs (Fold has merged). The sibling `bug/a-slice-row-reads-its-head-s-checks` (plan `an-issue-shows-its-plan-s`) touches `pr-row.ts` and the checks call sites in `fleet.ts`; `board.ts:3308` and `delivery-row-facts.ts` are outside its files, so expect no collision. Do not edit `pr-refresh.ts`, `foreign-pr-refresh.ts` or any `packages/fleet/**` file: that is Fold's ground.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
