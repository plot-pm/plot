## Implementation brief — one-person-one-agent-path (slice: One approval record)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/an-approved-plan-holds-one-approval-record` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice has no `waits:` line and no slice below it depends on it. It is one of the stops of the measured path (`docs/internal/path-measurements/2026-12-21.md`, finding #4353); `bug/plot-idea-writes-an-approvable-plan` (#4359) touches the same plan write in `/plot-idea` and runs separately, so keep this slice to the placeholder lines.

### What to build

Measured 2026-12-21 (Plot `main` at `94e3ce313`): after an in-session approval, the plan `docs/plans/2026-12-21-tally-median.md` held two `Approved:` lines, the real record and the template's placeholder:

```
- **Approved:** 2026-12-21, jwloka, in-session
- **Approved:** <date>, <who>, <channel>
```

After the start, the same plan also held `- **Started:** <date>, <who>, <branch>` beside the real `Started:` record. A parser that takes the last `Approved:` line reads the placeholder as the approval record.

Make a new plan carry no live placeholder `Approved:` or `Started:` line, and make an approval leave exactly one `Approved:` line. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Reproduce before you choose the side.** Both shipped templates (`skills/plot/templates/plan.md:18`, `.plot/templates/plan.md:20`) hold the two lines inside a `<!-- Transition records ... -->` comment. In a plan that reads as a comment they are not records, and `test/reconcile/approve-record-outside-comments.test.ts` already proves the approval appends outside that comment. So the live placeholder in the measured plan came from somewhere between the template and the approval: `/plot-idea` writing the plan (the agent copies the block without its comment markers), or the approval writing next to a line it did not recognise (below). Write the failing test first, run it, and read which line is live and when. The plan's `builds:` line names both the template and the approval write, and either may need the change.

**The approval writer is `insertStatusRecord`, and it already stops at an HTML comment.** `approve.ts:689` calls `insertStatusRecord` (`packages/domain/src/rules/plan-record-edit.ts:169`). It fills an *empty* `- **Approved:**` placeholder (`isEmptyPlaceholder`) and otherwise appends after the last list item before a comment. A line with the value `<date>, <who>, <channel>` is not empty, so it counts as a record and the real one appends beside it. That is why a live placeholder survives an approval; the writer is not what makes it live. Two fixes are open: write no live placeholder (preferred, because it removes the cause for `Started:` too), or make `isEmptyPlaceholder` treat the exact `<date>, <who>, <channel>` value as a slot. Do not widen it to any `<...>` value without a test, and keep `Delivered: <!-- YYYY-MM-DD -->` and the `Started:` append behaviour as they are. `plot-approve.sh` is a launcher over `board/plot-approve.mjs` and writes nothing, so there is no shell writer to keep in step. `deliver.ts` and `release-finish.ts` call the same function.

**Rules carried over unchanged:** read the plan the way `plot-plan-meta.sh` reads it, not by grepping the file (the round trip is the assertion, as in `approve-record-outside-comments.test.ts`); read the template from disk, never restate it in the test, or the test goes quiet when the template changes; the `Started:` record is written once per started branch and is never overwritten.

**Out of scope:** the approval dry run (#4354, `bug/the-approval-dry-run-says-already`), slice headings in `/plot-idea` (#4359), the board's reading of cards.

### Done when

The plan's slice line is the specification: a new plan carries no placeholder `Approved:` line, and an approval leaves exactly one `Approved:` record. The test the plan names fails first: **approving a plan created from the template leaves one `Approved:` line and no `<date>` placeholder in the file.** Lift these assertions, each because a naive fix passes without them:

- Create the plan the way `/plot-idea` does (from the template on disk, so both the shipped `skills/plot/templates/plan.md` and the `.plot/templates/plan.md` override are covered; read how `/plot-idea` and its test `test/reconcile/plot-idea-shape.test.ts` produce a plan before you choose the helper), approve it, and count `Approved:` lines in the file: exactly 1. A test that checks only the last line passes with a placeholder left above it.
- Assert the file holds no `<date>` and no `<who>` outside an HTML comment. This catches a fix that only reorders the lines.
- Start the plan (`Started:` for one branch) and assert no `<branch>` placeholder line is live. This catches a fix to `Approved:` alone.
- Approve through the approve entry (`plot-approve-command.mjs` / `approve.ts`, via `test/reconcile/approve-sandbox.ts`) and assert the single record there; `insertStatusRecord` has its own unit test in the domain package if you change it.
- `plot-plan-meta.sh` answers the real `approved_raw` for the approved plan.

Plus: add a changeset (description first, `bumps:` block last; `'plot': patch`, and name the skill if you edit a `SKILL.md`). If you change a template, the shipped `skills/plot/templates/plan.md` and the project's `.plot/templates/plan.md` stay in step. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Run `./scripts/check-plan-headings.sh` and `./scripts/check-changeset-packages.sh` if you edit a template or a changeset.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. Where the slice touches a `.sh` file, pay for growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. It records `→ #<number>` on this branch's line under `### One approval record` in the plan's `## Slices`; never edit the plan by hand. Push the first real commit as soon as it exists. Do not write `State:` or `Approved:` lines in any plan by hand: `plot-state-gate.sh` refuses it.

### Scope guard

Owned: `skills/plot/templates/plan.md`, `.plot/templates/plan.md`, `packages/domain/src/rules/plan-record-edit.ts` (`insertStatusRecord`, `isEmptyPlaceholder`) and, if `/plot-idea` is where the placeholder goes live, its plan write, `skills/plot-idea/SKILL.md` only where it copies the record block, and their tests (`test/reconcile/approve-record-outside-comments.test.ts` and a new test beside it).

Other slices of this plan in flight, verified against the plan's Status and Slices on `1436ed13b`: `bug/plot-init-starts-the-board-like-plot-board` (#4365) and `bug/plot-init-speaks-to-one-person` (#4366) own `skills/plot-init` and its entry script. None owns the templates or the approval write. `bug/the-approval-dry-run-says-already` (#4354) will touch the dry-run path of `approve.ts` later; leave that path alone so the two do not conflict.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
