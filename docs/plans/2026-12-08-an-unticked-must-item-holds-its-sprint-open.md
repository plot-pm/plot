# An unticked Must item holds its sprint open

> At a release finish, an unticked Must item that names no plan holds the release's open sprint open exactly as an unfinished Must plan does, and the finish's notes, its `already-released` detail and the board's Book as Released row name the item with its tier.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-axsy-run-proves-unattended
- **Issue:** #4004
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4005 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/an-unticked-must-item-holds-its-sprint-open`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- A release finish keeps the release's sprint open while a Must item with no plan is unticked, and names the item with its tier in its notes, its `already-released` detail and the Delivery tab's disabled Book as Released reason. An unticked Should or Could item with no plan is named and does not hold the sprint.

<!-- Board impact: the Delivery tab's `unbooked` row. `releaseUnbooked`'s `sprintHeld.musts` also names unticked Must items with no plan, as `[<item text>]`, so `bookReleasedAction` answers disabled with the held-sprint reason where only such an item holds the sprint, and `unbookedReleaseRow` names `sprint <slug> held open`. The contract field keeps its shape (`musts: string[]`). No plan-format, template or docs/plans change. Docs: skills/plot-release/SKILL.md step 5b, skills/plot-sprint/SKILL.md where it documents the item with no plan, and the `release-finish` sentence of CLAUDE.md › The Master Agent Uses The Controllers with its AGENTS.md mirror. -->

## Motivation

Verified on `origin/main` at `0e894518c` on 2026-12-08.

- Two sprints closed at their release finish while their goal was an unticked Must item with no plan: `plot-runs-axsy-unattended` at the 2.42.0 finish (`836f6d688`, 2026-12-07) and `plot-proves-axsy-unattended` at the 2.43.0 finish (`f4c61339a`, 2026-12-08). The item is `- [ ] A second person runs the Bitbucket run sheet …` under `### Must Have` in both files. A person carried it by hand to `the-axsy-run-proves-unattended` each time.
- **The finish's reader drops the item.** `scopeItems` (`packages/domain/src/rules/release-scope.ts:17-35`) matches only `^- \[[ x]\] \[<slug>\]`, so a line with no plan slug gives no slug and no tier. `releaseScopeSprintOf` (`:460-466`) spreads that answer into `ReleaseScopeSprint`, which has no field for an item with no plan.
- **The hold reads plans only.** `sprintCloseHold` (`release-scope.ts:429-435`) filters `open.slugs` for a Must tier and `sprintPlanUnfinished`. `releaseFinish` (`packages/domain/src/workflows/release-finish.ts:212-232`) closes the open sprint where that list is empty, and `releaseUnbooked` (`packages/domain/src/rules/release-unbooked.ts:90-95`) sets `sprintHeld` from the same list.
- **Every other reader of the sprint counts the item.** `itemsFrom` (`packages/domain/src/entities/sprint.ts:129-150`) reads a line with no plan as an item with `plan: ''`, and `scoreItem` (`:221-226`) scores it on its checkbox: `open` while unticked. `openPromises` (`packages/domain/src/transitions/sprint.ts:327-333`) counts an unticked Must with no plan as an open promise. `plot-sprint-release.sh`'s `emit_tier` reports the item with `slug: ""` and `delivered: "none"` and asks `board/plot-sprint-score.mjs`, which calls `scoreItem`; the shell no longer holds its own `item_state`. `corpus/sprint-score.corpus.test.ts` re-scores that wire and holds the pair in agreement.
- **The release gate already refuses on the item.** `release` (`packages/domain/src/workflows/release.ts:240-249`) refuses `must-haves-open` for every Must the collector scores `open` or `disputed`, and `itemLabel` (`:63-73`) names an item with no plan by its text, as `[<text>]`. So `/plot-release` step 0 refuses to cut past the item, and the finish closes the sprint past it. The two readers of one sprint give opposite answers.
- **Why the gate did not stop either cut.** `plot-release-gate.mjs` runs only in `/plot-release` step 0. The passkey merge (`POST /api/release-approve`) and `release-finish` do not ask it, and neither sprint file carries an `--ignore-sprint` override note. This plan does not change the cut path; it makes the finish, the last reader on that path, agree with the gate.

## Design

### Approach

- **Option (a), argued.** An unticked Must item with no plan holds the sprint open at the finish. Option (b), a sprint writer that refuses a Must with no plan, is rejected for three reasons. First, `plot-sprint-member.mjs` writes only plan members (`add <sprint> <slug> --tier …`, `packages/board/src/server/entry/sprint-member.ts`) and never writes a line with no plan, so a refusal there catches nothing; the line is written by hand or from the sprint template, which documents the bare form (`- [ ] <description>`). Second, a person's task such as a run in another repository has no branch, and a one-slice plan whose slice has no branch has nothing to merge and no delivery to record. Third, option (a) makes the finish agree with the release gate, `scoreItem`, `openPromises` and the corpus pair, which already count the item; option (b) would make every one of them change.
- **The reader.** `ReleaseScopeSprint` gains `openItems: readonly ScopeOpenItem[]`, where `ScopeOpenItem` is `{ tier: ScopeTier; text: string }`: the unticked items under Must, Should and Could that name no plan, in file order. `releaseScopeSprintOf` fills it from `itemsFrom(content)`, filtered to `plan === ''`, `checked === false` and a tier other than `deferred`. The finish thus reads a line with no plan through the same reader as `scoreItem`'s callers, and does not add a second parser of the bare form. The `<!-- … -->` tail of the item text is removed, as `emit_tier` removes it.
- **The hold.** `sprintCloseHold(open, plans)` returns `{ plans: string[]; items: string[] }`: the unfinished Must plan slugs as today, and the text of each `openItems` entry whose tier is `must`. The sprint is held where either list is non-empty. `sprintHoldNames(hold)` returns `[...plans, ...items.map((t) => `[${t}]`)]`, the label `itemLabel` gives an item with no plan and no ticket key, so the finish's notes and the release gate name the item the same way.
- **The finish.** `releaseFinish` reads the hold once. The left-open note becomes `sprint <slug> left open: <n> Must item(s) unfinished: <names>; close it with /plot-sprint close`, where `<n>` counts plans and items. The `already-released` detail names a held plan as `<slug> (phase <phase>)` and a held item as `[<text>] (no plan, unticked)`. The `not booked, unfinished in sprint <slug>` note gains each unticked item with no plan of every tier as `[<text>] (<tier>, no plan, unticked)`, so a Should or Could item is named and does not hold the sprint.
- **The row.** `releaseUnbooked` sets `sprintHeld` to `{ slug, musts: sprintHoldNames(hold) }` where the hold is non-empty. `bookReleasedAction` and `unbookedReleaseRow` read `sprintHeld` unchanged, so Book as Released is disabled with the held-sprint reason where nothing is owed and only an item with no plan holds the sprint. The contract field `sprintHeld.musts` keeps its type. The reason's wording `held open by unfinished Must:` already fits an item.
- **The corpus pair.** No shell side changes. `emit_tier` already reports the item and `scoreItem` already scores it `open`, so `corpus/sprint-score.corpus.test.ts` holds as today. The finish reads the sprint file through the domain only.
- **Docs.** The TSDoc of `ReleaseScopeSprint`, `releaseScopeSprintOf`, `sprintCloseHold`, `releaseFinish` and `releaseUnbooked`. `skills/plot-release/SKILL.md` step 5b: "unless a Must plan of that sprint is unfinished" becomes "unless a Must plan of that sprint is unfinished or a Must item with no plan is unticked", with the new note wording. `skills/plot-sprint/SKILL.md`, where it documents the item with no plan: an unticked Must item with no plan holds the sprint open at the release finish. The `release-finish` sentence of CLAUDE.md › The Master Agent Uses The Controllers ("unless a Must plan of that sprint is unfinished") with its `AGENTS.md` mirror, regenerated by `./scripts/check-agents-md.sh --write`.

### Open Questions

- [ ] `[question-ticked-means-done]` A ticked Must item with no plan holds nothing, because its checkbox is its one source (`scoreItem`, `'no-plan-named'`). A person ticks the item when the run happens. Is that enough proof for a sprint goal, or should a goal item carry a reference the finish can check? This plan keeps the checkbox, as the release gate does.
- [ ] `[risk-cut-path-skips-the-gate]` The passkey release path does not ask `plot-release-gate.mjs`, so a release can still merge past an open Must. After this plan the sprint stays open and the finish names the item, but the cut is not refused. A gate on `release-approve` is a separate plan.

## Slices

### Finish holds on an item

- `bug/an-unticked-must-item-holds-its-sprint-open` — `releaseScopeSprintOf` reads the unticked items with no plan through `itemsFrom`; `sprintCloseHold` holds the sprint on an unticked Must item; `releaseFinish` and `releaseUnbooked` name the item with its tier; docs in plot-release step 5b, plot-sprint, CLAUDE.md and AGENTS.md <!-- builds: sprintHoldNames, the labels of the Must plans and Must items that keep a release's sprint open --> <!-- tests: domain tests that fail before the fix. rules-release-scope.test.ts: releaseScopeSprintOf over a sprint file with `- [ ] A second person runs …` under ### Must Have gives openItems [{tier: must, text}], a ticked item and a Deferred item give none, and a `<!-- pr: … -->` tail is removed; sprintCloseHold answers items [text] for an unticked Must item and items [] for an unticked Should or Could item. workflows-release-finish.test.ts: every Must plan Delivered and one unticked Must item gives closeSprint null and the left-open note naming `[<text>]`, while the release still books; the same item ticked closes the sprint; an unticked Should item closes the sprint and is named in the unfinished note with tier should; nothing owed and only the item holding answers already-released naming `[<text>] (no plan, unticked)` and not saying the sprint is closed. release-unbooked.test.ts: sprintHeld.musts names `[<text>]` where only the item holds, and is null where only a Should item is unticked. delivery-row-form.test.ts: bookReleasedAction is disabled with the held-sprint reason naming `[<text>]` where plans is empty and only the item holds. --> → #4006

## Notes

Created on 2026-12-08 from issue #4004. The issue's facts hold on `origin/main` at `0e894518c`: both sprint files carry the item under `### Must Have`, unticked, and both closed in their release commit.

**One slice.** The reader, the hold, the finish and the row share `sprintCloseHold`, and a slice that changed the hold without the row would enable Book as Released for a sprint the finish then refuses to close.

**Not in scope.** `openPromises` returns `item.plan` for each open promise, which is `''` for an item with no plan; it has no production caller (`packages/domain/src/index.ts:533` re-exports it). The cut path's missing gate is `[risk-cut-path-skips-the-gate]`.
