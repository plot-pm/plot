## Implementation brief — the-board-shows-a-planned-sprint

- **Plan (canonical):** docs/plans/2026-12-19-the-board-shows-a-planned-sprint.md on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4309 merged
- **Branch:** `bug/the-board-shows-a-planned-sprint` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR review per repo convention (Review app, `plot/review`)

This plan has one slice, so nothing waits on it and it waits on nothing.

### What to build

Issue #4308, measured 2026-12-19: the sprint `one-person-one-agent-path` was created in `Planning` and `/api/board` answered `"sprints": []`. The board reads sprints only through the `active/` index, and `plot-sprint-state.sh` links `active/<slug>.md` only on the move to `Active`. Your fix is the fix when a `Planning` or `Committed` sprint file with no `active/` link yields one card with `phase: Planning` (or `Committed`), and a `Closed` file yields none.

Build on what exists:

1. **Two domain rules** in `packages/domain/src/rules/`. One answers whether a sprint is shown: `true` for `Planning`, `Committed`, `Active`; `false` for `Closed` and for a state that does not parse. One answers whether a sprint is Active. Both read the words of `SprintStateSchema`, so the list of states stays one list.
2. **One domain workflow beside `activeSprintFiles`** (`packages/domain/src/workflows/active-sprints.ts:107`). It lists the regular `.md` files at the top of `sprintDir` at the ref, reads them in one `readBlobs` batch, and keeps each file the shown rule keeps.
3. **Three reads switch to it.** `refSprintCards` (`board.ts:1725`) and `readSprints` (`board-card-reads.ts:161`) call the new workflow. `workingTreeSprints` (`board.ts:1827`) lists the same top-level files on disk instead of `<sprintDir>/active`. Each sprint keeps the slug and basename it has today, so the ref-wins merge by slug in `addSprint` / `mergeSprints` (`board.ts:1745`, `:3211`) does not change.
4. **Readers that mean Active filter through the Active rule**: `sprintFilterOptions` (`filters.ts:144`), the per-sprint chips of the chip row (`rules/chip-row.ts`), and the versions passed to `releaseTagsFor` (`release-unbooked-reading.ts:165`). Readers that resolve a plan's `Sprint:` field to a card (`plan-facts.ts:93`, `story-facts.ts:83`, `App.tsx:947`) take any shown sprint, so a plan in a Planning sprint links to it.
5. **A non-Active sprint shows its state.** The card already carries `phase` and `SprintModal.tsx:105` prints it. Where the board lists sprints beside each other, a `Planning` or `Committed` sprint carries its state word. The domain decides that word; the component does not (the repo's "every rendered state is a domain property" rule).

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **The index keeps meaning Active.** Do not link `Planning` or `Committed` sprints into `active/`, and do not change `plot-sprint-state.sh`. The fleet, `sprint-scope-ref.ts` and the release gates read `activeSprintFiles` and must keep reading it; widening that index would put a sprint that has not started into the fleet's scope. `activeSprintFiles` stays unchanged.
- **List the files, not the index.** The `active/` listing cannot answer this because the link does not exist for these states (`plot-sprint-state.sh:175-180`). Do not add a link-on-create instead: that moves the defect into a script and changes what "active" means for every other reader.
- **A `Closed` sprint yields no card.** The sprint directory holds every Closed sprint since 2026-W34; showing them is out of scope.
- **Open questions carry the plan's recommendation as the decision for this slice.** Do not widen:
  - `[question-filter]`: the sprint filter keeps its Active rule. No option for a Planning sprint in this slice.
  - `[question-membership]`: the Mine and My-sprint chips read Active sprints only.
  - `[question-old-files]`: read all top-level files in one `readBlobs` batch and **measure the build time in the slice** before you build a cheaper reading. Put the number in the PR body.
- **`sprintMembershipLookup` has other callers the plan names only by implication.** `App.tsx:1017`, `Swimlanes.tsx:143` and `Board.tsx:155` each call `sprintMembershipLookup(board.sprints)`. Once `board.sprints` carries Planning sprints, those three would count a Planning sprint's members for the Mine and My-sprint chips, which `[question-membership]` rules out. Pass them the Active sprints only, through the Active rule. This is the consumer a naive change misses; the plan's slice text says to list each reader of `board.sprints`, `mergeSprints` and `refSprints`, so run that grep and cover every hit (the `filters.ts:21` and `:73` comments say the lookup also accepts `FleetSprint[]`, which stays as is).
- **Carried-over rules:** absent is not false (a state that does not parse is "not shown", never "Active"). Read exit codes, not emptiness.

### Done when

The plan's `## Slices` `tests:` list is the specification: tests that fail before the change.

- `packages/domain/test`: the shown rule answers `true` for Planning, Committed, Active and `false` for Closed and an unparsed state. The listing workflow over a fake `Refs` with one sprint file per state returns the Planning, Committed and Active files and not the Closed one, **with no `active/` entry present**. That last condition is the one a naive change passes without: a test whose fixture still carries an `active/` link would pass against the old index read.
- `packages/board/test/unit/sprint-members.test.ts`: `collectSprints` over a sprint directory with a Planning file and no `active/` link returns one card with `phase` Planning; over a Closed file it returns none.
- `packages/board/test/unit`: `buildBoard`'s `sprints` carry the Planning sprint, and `sprintFilterOptions` over the same board offers only the Active sprint. Add the same assertion for the chip row's per-sprint chips and for `sprintMembershipLookup`'s callers, so the three callers above are covered and not only the filter.
- The TSDoc of `workingTreeSprints`, `refSprintCards`, `collectSprints`, `readSprints` and `sprintFilterOptions` no longer says the board reads `active/`. Factual TSDoc only: what it does, parameters, return, failure. No history.

Plus the repo's gates:

- Functions you write are arrows (`export const f = (…) => …`), in the domain package and in board files alike.
- Add a changeset: description first, `bumps:` block last, package `'@plot-pm/board'` or `'plot'`. Run `./scripts/check-changeset-packages.sh`.
- Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`).
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay for. Keep it that way.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/` (two new sprint rules and `chip-row.ts`), `packages/domain/src/workflows/` (the new listing beside `active-sprints.ts`, and `board-card-reads.ts`), `packages/board/src/server/board.ts`, `packages/board/src/server/release-unbooked-reading.ts`, `packages/board/src/app/lib/filters.ts`, the three `sprintMembershipLookup` callers, the matching tests, and one changeset.

It does not own `skills/plot/scripts/plot-sprint-state.sh`, `activeSprintFiles`, the fleet, `sprint-scope-ref.ts`, or the sprint template. No other branch for this plan is in flight: `git ls-remote --heads origin 'bug/the-board-shows*'` returned nothing at dispatch. The sprint `one-person-one-agent-path` is the sprint file whose absence prompted the issue; do not edit it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
