## Implementation brief — an-unticked-must-item-holds-its-sprint-open

- **Plan (canonical):** docs/plans/2026-12-08-an-unticked-must-item-holds-its-sprint-open.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4005 merged
- **Branch:** `bug/an-unticked-must-item-holds-its-sprint-open` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** PR review through the repo's review channel (`Review: pr`)

One slice; nothing waits on it and it waits on nothing.

### What to build

Two sprints (`plot-runs-axsy-unattended` at the 2.42.0 finish, `plot-proves-axsy-unattended` at the 2.43.0 finish) closed at their release finish while their goal, an unticked `- [ ] A second person runs the Bitbucket run sheet …` under `### Must Have`, was still open. The finish reader never saw the item: `scopeItems` (`packages/domain/src/rules/release-scope.ts`) matches only `^- \[[ x]\] \[<slug>\]`, `ReleaseScopeSprint` has no field for a line with no plan, and `sprintCloseHold` filters plan slugs only. Meanwhile `release` (`workflows/release.ts`) already refuses `must-haves-open` on the same item, `scoreItem` scores it `open`, and `openPromises` counts it. Build the finish's agreement with them:

- `ReleaseScopeSprint` gains `openItems: readonly ScopeOpenItem[]` (`{ tier: ScopeTier; text: string }`). `releaseScopeSprintOf` fills it from `itemsFrom(content)` (`entities/sprint.ts`), filtered to `plan === ''`, `checked === false`, tier not `deferred`, in file order. Strip the `<!-- … -->` tail from the text, as `emit_tier` does.
- `sprintCloseHold(open, plans)` returns `{ plans: string[]; items: string[] }`: unfinished Must plan slugs as today plus the text of each `openItems` entry with tier `must`. The sprint is held where either list is non-empty. `sprintHoldNames(hold)` returns `[...plans, ...items.map((t) => `[${t}]`)]`, the label `itemLabel` in `release.ts` gives an item with no plan.
- `releaseFinish` (`workflows/release-finish.ts`) reads the hold once. Left-open note: `sprint <slug> left open: <n> Must item(s) unfinished: <names>; close it with /plot-sprint close`, `<n>` counting plans and items. The `already-released` detail names a held plan `<slug> (phase <phase>)` and a held item `[<text>] (no plan, unticked)`. The `not booked, unfinished in sprint <slug>` note gains every unticked item with no plan, of every tier, as `[<text>] (<tier>, no plan, unticked)`; a Should or Could item is named and does not hold.
- `releaseUnbooked` (`rules/release-unbooked.ts`) sets `sprintHeld` to `{ slug, musts: sprintHoldNames(hold) }`. `bookReleasedAction` and `unbookedReleaseRow` read `sprintHeld` unchanged; the contract field keeps its type.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **Option (a), not a sprint-writer refusal.** `plot-sprint-member.mjs` writes only plan members and never a line with no plan, so a refusal there catches nothing; the bare form is documented in `templates/sprint.md` and written by hand. A person's task such as a run in another repository has no branch, so a one-slice plan for it has nothing to merge. Option (a) also makes the finish agree with the release gate, `scoreItem`, `openPromises` and the corpus pair, which option (b) would all change.
- **No second parser of the bare form.** Read it through `itemsFrom`, the reader `scoreItem`'s callers use. Do not add a regex to `scopeItems`.
- **No shell change.** `plot-sprint-release.sh`'s `emit_tier` already reports the item (`slug: ""`, `delivered: "none"`) and asks `board/plot-sprint-score.mjs`; `corpus/sprint-score.corpus.test.ts` holds as today. The shell has no `item_state` any more. If that corpus test fails, the branch stops; adjust neither side to pass it.
- **A ticked item holds nothing; the checkbox is its one source** (`scoreItem`, `'no-plan-named'`). Open question `[question-ticked-means-done]` keeps this.
- **Not in scope:** gating `release-approve` on `plot-release-gate.mjs` (`[risk-cut-path-skips-the-gate]`, a separate plan) and `openPromises` (no production caller).
- **Carried-over invariants:** absent is not false — a sprint file with no items under a tier gives `openItems: []`, never a refusal. Read exit codes, not emptiness.

### Done when

The plan's `## Done when` and its `<!-- tests: -->` note are the specification. Tests that fail before the fix and exist because a naive implementation passes without them:

- `rules-release-scope.test.ts`: `openItems` over a sprint with `- [ ] A second person runs …` under `### Must Have` gives `[{tier: must, text}]`; a ticked item and a Deferred item give none; a `<!-- pr: … -->` tail is removed. Catches a reader that still drops the line, or leaks the comment into the label.
- `sprintCloseHold`: `items: [text]` for an unticked Must item, `items: []` for an unticked Should or Could item. Catches holding on every tier.
- `workflows-release-finish.test.ts`: all Must plans Delivered plus one unticked Must item gives `closeSprint` null, the left-open note naming `[<text>]`, and the release still books; the same item ticked closes the sprint; an unticked Should item closes the sprint and appears in the unfinished note with tier `should`; nothing owed and only the item holding answers `already-released` naming `[<text>] (no plan, unticked)` and does not say the sprint is closed.
- `release-unbooked.test.ts`: `sprintHeld.musts` names `[<text>]` where only the item holds, and `sprintHeld` is null where only a Should item is unticked.
- `delivery-row-form.test.ts`: `bookReleasedAction` is disabled with the held-sprint reason naming `[<text>]` where `plans` is empty and only the item holds.

Plus: docs — TSDoc of `ReleaseScopeSprint`, `releaseScopeSprintOf`, `sprintCloseHold`, `releaseFinish`, `releaseUnbooked`; `skills/plot-release/SKILL.md` step 5b ("unless a Must plan of that sprint is unfinished or a Must item with no plan is unticked", with the new note wording); `skills/plot-sprint/SKILL.md` where it documents the item with no plan; the `release-finish` sentence in CLAUDE.md › The Master Agent Uses The Controllers, then `./scripts/check-agents-md.sh --write` for the AGENTS.md mirror. Update each touched skill's Model Guidance table only if a step changed. Add a changeset (description first, `bumps:` block last; skills `plot-release` and `plot-sprint` patch; package `plot`).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI; a failure there comes back as a correction. Do not run `test:e2e` locally. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake; if that changes, growth is paid for in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit generated bundles never: `scripts/check-no-bundle-diff.sh` refuses them.

### Scope guard

This branch owns `packages/domain/src/rules/release-scope.ts`, `rules/release-unbooked.ts`, `workflows/release-finish.ts`, their tests, the `bookReleasedAction` / `unbookedReleaseRow` tests, the two SKILL.md files named above, CLAUDE.md and AGENTS.md, and one changeset. No other slice of this plan exists. `release.ts`, `entities/sprint.ts`, `transitions/sprint.ts` and the shell scripts are read, not changed. At dispatch `origin/main` is one commit past the plan's approval and no other branch is known to touch these files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
