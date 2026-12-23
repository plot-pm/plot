# The board shows a planned sprint

> The board lists sprints only from the sprint directory's `active/` index, which `plot-sprint-state.sh` links only on the move to `Active`, so a sprint in `Planning` or `Committed` is missing from `/api/board`; the board reads every sprint file whose state is `Planning`, `Committed` or `Active`, marks each with its state, and the consumers that mean an Active sprint keep reading only those.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** one-person-one-agent-path
- **Issue:** #4308
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-19, jwloka, plan-PR #4309 merged
- **Started:** 2026-12-19, Jan Wloka, `bug/the-board-shows-a-planned-sprint`
- **Delivered:** 2026-12-19
- **Released:** 2026-12-21, v3.2.0

## Changelog

- The board's `/api/board` carries a sprint card for every sprint file in `Planning`, `Committed` or `Active`, each with its state in `phase`. A `Closed` sprint yields no card.
- The sprint filter, the per-sprint chips and the release readings that mean an Active sprint keep reading only the Active sprints, through one domain rule.
- The `active/` index keeps meaning Active, and `plot-sprint-state.sh` is unchanged.

<!-- Board impact: the board's sprint list grows by the Planning and Committed sprints, each marked with its state; the sprint directory layout, the sprint template and the helper scripts are unchanged. -->

## Motivation

Issue #4308, measured 2026-12-19: a new sprint `one-person-one-agent-path` was created in `Planning` with a Must plan and a Release. The board's `/api/board` answered `"sprints": []`, and the person asked why the sprint was missing. The sprint appeared only after it moved to `Active`, two days before its planned start. A person cannot review or refine a sprint on the board before it starts.

Verified on `origin/main` at `32d2ce03b` on 2026-12-19. The cited lines hold:

- **The working-tree read lists `active/` only.** `workingTreeSprints` (`packages/board/src/server/board.ts:1827`) joins `<sprintDir>/active` at `:1828` and parses each entry after `realpathSync`.
- **The ref read lists `active/` only.** `refSprintCards` (`board.ts:1725`) calls `activeSprintFiles` (`packages/domain/src/workflows/active-sprints.ts:107`), which resolves only `active/*.md` entries. `readOwnEstate` (`board.ts:2554`) and `collectSprints` (`board.ts:1687`) read the ref through it, and `mergeSprints` (`board.ts:1745`, called at `:3211`) adds the working-tree sprints.
- **The served read lists `active/` only.** `readSprints` (`packages/domain/src/workflows/board-card-reads.ts:161`) calls `activeSprintFiles` too, and `board.ts:2800` maps its answer to `refSprints`.
- **The link follows only `Active`.** `skills/plot/scripts/plot-sprint-state.sh:175-180` writes `active/<slug>.md` on a move to `Active` and removes it on a move to `Closed`. A sprint created in `Planning` or moved to `Committed` has no link.
- **The card already carries its state.** `SprintCardSchema` (`packages/board/src/contract/schema.ts:893`) has `phase`, and `SprintModal` prints it (`packages/board/src/app/components/SprintModal.tsx:105`).
- **Several readers of `board.sprints` mean Active.** `sprintFilterOptions` (`packages/board/src/app/lib/filters.ts:144`) states that `board.sprints` is the read of `active/` and offers every entry. The chip row (`packages/domain/src/rules/chip-row.ts:26-34`) makes one chip per Active sprint. `releaseTagsFor` (`packages/board/src/server/release-unbooked-reading.ts:165`) takes the versions the Active sprints name.

No merged PR since 2026-12-10 changes these reads, and no open plan or plan PR covers the issue.

## Design

### Approach

- **`[decision-state-decides]` One domain rule decides which sprint the board shows.** A rule in `packages/domain/src/rules/` answers `true` for `Planning`, `Committed` and `Active`, and `false` for `Closed` and for a state that does not parse. A second rule answers whether a sprint is Active. Both read `SprintStateSchema`'s words, so the list stays one list.
- **`[decision-list-the-files]` The board's three sprint reads list the sprint files, not the index.** A new domain workflow beside `activeSprintFiles` lists the regular `.md` files at the top of `sprintDir` at the ref, reads them in one `readBlobs` batch, and keeps each file that the board rule shows. `refSprintCards` and `readSprints` call it, and `workingTreeSprints` lists the same top-level files on disk. Each sprint keeps the slug and basename it has today, so the ref-wins merge by slug in `addSprint` is unchanged.
- **`[decision-active-stays]` `activeSprintFiles` and the `active/` index keep meaning Active.** The fleet, `sprint-scope-ref.ts` and the release gates keep their reads. `plot-sprint-state.sh` writes no link for `Planning` or `Committed`.
- **`[decision-active-consumers]` Every reader of `board.sprints` that means Active filters through the Active rule.** The slice lists each reader of `board.sprints`, `mergeSprints` and `refSprints`. `sprintFilterOptions`, the chip row's per-sprint chips and the versions passed to `releaseTagsFor` take Active sprints only. A reader that resolves a plan's `Sprint:` field to a card (`plan-facts.ts:93`, `story-facts.ts:83`, `App.tsx:947`) takes any shown sprint, so a plan in a Planning sprint links to it.
- **`[decision-marked]` A non-Active sprint shows its state.** The card carries `phase` as today, and `SprintModal` prints it. Where the board lists sprints beside each other, a `Planning` or `Committed` sprint carries its state word, decided by the domain and not in the component.

### Open Questions

- [ ] `[question-filter]` Does the sprint filter offer a Planning or Committed sprint, labelled with its state? It lets a person see the plans a sprint plans to take before it starts. Recommendation: no in this slice; the filter keeps its Active rule, and a labelled option is its own change.
- [ ] `[question-membership]` `sprintMembershipLookup` (`filters.ts:25`) builds membership from every sprint it is given. Does a plan in a Planning sprint count as a sprint member for the Mine and My-sprint chips? Recommendation: no; the chips read Active sprints only.
- [ ] `[question-old-files]` The sprint directory holds every Closed sprint since 2026-W34, so the new listing reads more blobs per board build. Does the listing read each file's `State:` line before the full parse? Recommendation: read all top-level files in the one `readBlobs` batch and measure the build time in the slice before a cheaper reading.

## Slices

### The board reads every open sprint

- `bug/the-board-shows-a-planned-sprint` — the board's ref, served and working-tree sprint reads list the sprint files and keep Planning, Committed and Active; the readers that mean Active filter through one rule <!-- builds: the shown and Active sprint rules in packages/domain/src/rules, the sprint-file listing workflow beside activeSprintFiles, refSprintCards and workingTreeSprints in board.ts, readSprints in board-card-reads.ts, the Active filter in sprintFilterOptions, the chip row and the release-tag versions, the TSDoc of each changed reader --> <!-- tests: tests that fail before the change. packages/domain/test: the shown rule answers true for Planning, Committed and Active and false for Closed and an unparsed state; the listing workflow over a fake Refs with one sprint file per state returns the Planning, Committed and Active files and not the Closed one, with no active/ entry present (fails before: the export is missing). packages/board/test/unit/sprint-members.test.ts: collectSprints over a sprint directory with a Planning file and no active/ link returns one card with phase Planning, and over a Closed file returns none (fails before: zero cards for the Planning file). packages/board/test/unit: buildBoard's sprints carry the Planning sprint and sprintFilterOptions over the same board offers only the Active sprint --> → TBD → #4314

## Notes

Created on 2026-12-11 from issue #4308. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The reads and the readers that mean Active change together: listing Planning sprints without the Active filter would offer a sprint that has not started in the sprint filter and the chip row.

**Docs to update:** the TSDoc of `workingTreeSprints`, `refSprintCards`, `collectSprints`, `readSprints` and `sprintFilterOptions`, which state that the board reads `active/`.

**Proposed MoSCoW tier:** Should. The defect misleads a person: the board says no sprint exists while one is planned, and the person cannot review it before it starts. It loses no work, merges or deletes nothing, and does not block the fleet.
