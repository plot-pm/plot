# The bundle-drift line says what to do

> The board's bundle-drift warning and the fleet status's tick-age line say what the reading means and what to do, and drop the internal label "(evidence, not the verdict)".

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3726
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/the-bundle-drift-line-says-what-to-do`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- The board's bundle-drift warning reads "The board runs older code than <file>: the file changed after the board started. Restart the board to load it.", and adds that the runs it starts are not affected where the spawn contract still matches.
- `plot-fleetctl.sh --status` prints `last tick: <N>s ago (a busy tick writes at most every 60 s)` without the label "(evidence, not the verdict)".

<!-- Board impact: the status entry's wording changes. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04.

- `bundleDriftText` (`packages/domain/src/rules/spawn-contract.ts:202`) prints `bundle differs from <path> (evidence, not the verdict)`. The board shows it as a status entry (`:247-255`) and prints it from `packages/board/src/server/entry/main.ts:487`, `:495` and `:534`. The text names no cause and no action, and the label comes from the brief `the-board-and-fleetd-report-their-contract`, where it told an implementer not to fold the hash difference into `stale`.
- `skills/plot/scripts/plot-fleetctl.sh:834` and `:869` print `last tick: <N>s ago (evidence, not the verdict — a busy tick writes at most every 60s)`.
- Tests pin the text: `packages/domain/test/spawn-contract.test.ts:146-147`, `:157-158`, `:173`; `packages/board/test/unit/ask-spawner.test.ts:280`; `test/reconcile/boardctl.test.mjs:565`; `test/reconcile/fleetctl.test.mjs:2388`; and the parser fixture `packages/board/test/unit/supervisor-reading.test.ts:17`.

## Design

### Approach

- `bundleDriftText` states the fact, the cause and the action, and adds "Its spawn contract still matches, so the runs it starts are not affected." where the contract numbers are equal. It stays a separate line from the `current` / `stale` / `unknown` word, as the brief requires.
- The two `plot-fleetctl.sh` lines drop the label and keep the 60 s fact. `supervisor-reading.ts` must still parse the line; the slice changes the parser only if it reads the label.

### Open Questions

- [ ] `[question-compare-installed-version]` Should the board compare against the installed plugin version instead of the file hash, so a marketplace checkout that follows `main` does not warn on every pull? Recommended: not in this plan; #3726 names it as an unverified observation and a separate question.

## Slices

### Drift wording

- `bug/the-bundle-drift-line-says-what-to-do` — `bundleDriftText` and the two `plot-fleetctl.sh` tick-age lines state fact, cause and action without the label, with a changeset for `plot` <!-- tests: spawn-contract.test.ts pins the new text for equal and different contract numbers; ask-spawner.test.ts, boardctl.test.mjs and fleetctl.test.mjs pin the new lines; supervisor-reading.test.ts parses the new tick line; a grep finds no "evidence, not the verdict" in shipped output strings --> → #3890

## Notes

Created on 2026-12-04 from the Could items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, the tier of #3726 in the sprint. One small slice; it fits before 2026-12-12.
