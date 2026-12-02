## Implementation brief — a-fleet-implements-a-plan-from-a-planning-repository (Board)

- **Plan (canonical):** docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `feature/the-board-shows-plans-from-the-planning-repository` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is the fourth slice of the plan. It waits on `feature/a-fleet-reads-plans-from-a-planning-clone` only, which merged as #3823 on 2026-12-02. The Records slice (#3834) and the Delivery slice (#3846) are merged and not prerequisites; the Docs slice waits on Delivery, not on this slice.

### What to build

Slice 1 lets fleetd, the fleet scan and the pulse read approved plans from a declared `Plan source` clone. The board's plan cards do not yet say so. With the key declared, an operator looking at the board of the code repository sees plans whose files live in another repository, and nothing on a card names that repository. A slice line that places its branch in a third repository reads as an ordinary row. Three things to show:

1. **The plans of the plan source are listed.** Check first which path serves them. The board takes its plan estate from fleetd's snapshot where it serves one (`readServedEstate`, `packages/board/src/server/board.ts:2787`) and otherwise reads it itself (`readOwnEstate`, `:2421`). fleetd's walk already reads the clone through `planningCloneFor(...).read()` (`packages/fleet/src/server/entry/registryd-main.ts:927`). The board's own estate reader does not call `planningCloneGit` today, and `grep planningClone packages/board/src/server/board.ts` returns nothing. Settle by reading both paths which of them already lists a source plan and which does not, and route the one that does not through the same verdict (`PlanningCloneVerdict`, `rules/planning-clone.ts`). A board running with no fleetd must list the same plans as one with fleetd.
2. **Each card names the planning repository.** The verdict's `source` arm carries `repo` (`owner/repo`) and `root`. A card for a plan read from the clone carries that repository's `owner/repo`; a card for this repository's own plan carries nothing, and a board with no key declared renders as today.
3. **A slice that names another repository shows as foreign.** The pulse already carries `foreign_repo` on a branch row (`packages/domain/src/entities/fleet.ts:240`, filled at `workflows/plan-walk-assembly.ts:519`), and `plan-walk-report.ts:67` already words it for the scan report: *"foreign — lives in <repo>, not claimed here"*. The card's slice rows and agent rows do not show it. Show it from that field. In a code repository, a line that names this repository reads native, and a line naming no repository or another one reads foreign (`sliceForeignRepo`, `rules/slice-foreign-repo.ts`); do not re-derive native or foreign in a component.

Observable result: with `Plan source` declared, the board lists the clone's plans, each card names the planning repository, and a slice in a third repository reads as foreign with that repository named. Without the key, the board payload and the rendered cards are byte-identical to today's on the same fixture.

### The decisions the plan settles — do not re-derive them

**The fleet runs in the code repository, and so does the board.** The board of the code repository lists the plan source's plans (the plan's Changelog and Board impact line). Do not build a board of the planning repository, and do not add a second board process. The reverse direction was rejected in slice 1 because it moves six steps across the repository boundary.

**The source is a local clone path read at `origin/<default>`, never its working tree.** A card's text comes from the fetched ref. Do not add a host read of plan files; no port offers one. The board reads the clone `offline` (`planningCloneGit(context).read({ offline: true })`), as `plan-for-branch.ts:66` and `slice-pr.ts:248` do, and does not fetch: fleetd and the fleet scan own the fetch cadence (`[risk-two-fetches]`). A board that fetched a second repository per request is the named risk.

**An unreadable clone answers `unknown` and the board claims nothing.** `clone-unreadable`, `no-origin`, `no-default-branch`, `not-fetched`, `fetch-failed`, `own-plans-unread`, `same-repository` and `two-homes` each read *not known*. They never read as *this repository's own plans* and never as *no plans*. The board shows the verdict's own sentence, `planningCloneSentence(reason, root)`, so the operator can see which refusal to repair. Measured 2026-08-27: an empty answer read as "no plans" refused four fully-merged plans. Test one refusal by name and assert the board does not fall back to `docs/plans/` of the code repository.

**The name `PlanSource` already means something else on the board.** `PlanSourceSchema` (`packages/board/src/contract/schema.ts:788`) and `PlanSourceLine.tsx` report *which ref the board read its plans from* and how old the read is. They are provenance of the board's own read, not the `Plan source` config key. Do not extend `PlanSourceSchema` for the planning repository, and do not name a new field `planSource`. Pick a distinct name (`planningRepo` or `homeRepo` reads clearly), and say in the field's TSDoc which of the two it is. A reader who sees `planSource.ref` beside `Plan source: ../ws` will otherwise conflate them.

**The decision is a domain property, and the component renders it.** The repo's testability rule (`## The Layering Rule`, *Every rendered state is a domain property*) applies: *which repository a card names* and *whether a slice row reads foreign* are computed in the domain (`planCardFacts`, `packages/domain/src/rules/plan-card-facts.ts:290`, or a rule beside it) and asserted in a unit test, and a component prints them. A `.tsx` that compares `owner/repo` strings is the defect this plan's `tests:` line (*a domain property names the plan source for each card*) exists to prevent. The browser test then proves one thing only: the text is shown.

**Foreign is a fact of the slice, and a third repository is not an error.** A slice that names another repository is not startable here (`isAutoDispatchable` excludes it, `auto-dispatch.ts:279`; a dispatch refuses `branch-foreign`, `:753`). Show the Start control for such a row disabled with that reason, never hidden — controls always show, disabled with the missing criterion. Do not add a second refusal path in the board; take the reason from the domain's.

**A line that places no repository is not native in the code repository.** `Impl: other repo` in the planning repository means the work is not there. A card in the code repository's board whose plan has no slice naming this repository therefore has no startable slice and shows none. No new line form is added.

**Rules carried over from related work.** Absent is not false: a missing field is *not known*, never *own repository*. The board client casts its payload rather than parsing it (`PlanSourceLine.tsx` header), so a new field is optional at runtime as well as in the schema, and a component must survive its absence from an older server. Read exit codes, not the emptiness of stdout.

**Layering and style.** The board calls the domain, and only an adapter spawns. Add no `spawn` or `execFile` outside `adapters/`; the CI ratchet counts them (`allowed=28`). New functions are arrows, and neighbours stay as they are. No `quatico/...` name appears in code, tests or docs outside plain fixtures.

### Done when

The slice's `tests:` line in the plan is the specification:

- A domain property names the plan source for each card.
- A board unit test renders it.

Assertions a naive implementation would pass without:

- **A board with no key.** The `/api/board` payload for the same fixture is unchanged, field for field, and no card carries the new field. Catches a default that writes `''` or the code repository's own name onto every card.
- **A plan of this repository beside a source plan.** With the key declared and a plan under this repository's `docs/plans/`, the own plan carries no repository name and the source plan carries the clone's. Catches a per-board flag where a per-card fact is needed. (`two-homes` refuses the key while an unfinished own plan exists; use a Delivered own plan.)
- **A slice naming a third repository.** The row reads foreign with that repository named, and its Start control is disabled with that reason. Catches a row that shows `eligible` because its own branch name matches no ref.
- **A slice naming this repository.** The row reads native and startable. Catches a foreign test that compares against the planning repository instead of the code repository.
- **An unknown clone.** The board lists no source plans, shows the refusal sentence naming the path, and lists none of `docs/plans/` as a substitute.
- **An older server's payload.** The component renders with the new field absent and does not throw. Catches a dereference that blanks the page.
- **A board with no fleetd.** The same plans list as with one. Catches a change to one of `readServedEstate` and `readOwnEstate` only.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add one changeset: description first, `bumps:` block last, `plan:` line inside the block. The board package is `@plot-pm/board`. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice has no reason to touch a `.sh` file, and if it does, pay for the growth in the same change. Do not edit the generated `board-server.mjs` bundle; `scripts/check-no-bundle-diff.sh` refuses it, and `scripts/check-card-presentation.sh` holds the card's presentation rules, so read it before adding a card field. Run `pnpm run typecheck` for the board package.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line under `## Slices`. The plan is in this repository, so the short form is right here.
- The `Started:` record is already booked with this brief. Do not write a second one.

### Scope guard

This branch owns: the board's plan estate readers in `packages/board/src/server/board.ts` (the one that does not yet read the clone), the card fact for the planning repository in `packages/domain/src/rules/plan-card-facts.ts` and its readings, the card and agent-row presentation of a foreign slice, the board contract field and its tests. It does not touch: the plan read of slice 1 beyond calling it, the record writers of slice 2 (`brief-book.ts`, `record-pr.ts`, `record-repo.ts`, `rules/record-home.ts`), the auto-deliver code of slice 3 (`packages/fleet/src/shared/auto-deliver.ts`), `PlanSourceSchema` and `PlanSourceLine.tsx`'s existing meaning, or `skills/plot/SKILL.md` prose (Docs slice).

Other branches in flight in sprint `plot-builds-axsy`: the Docs slice waits on Delivery and holds only skill prose, so no shared file is expected. `board.ts` and `schema.ts` are large and shared across the board's branches, so expect nearby hunks and rebase onto `main` before opening the PR. Check `git log origin/main -5 -- packages/board/src/server/board.ts` at start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
