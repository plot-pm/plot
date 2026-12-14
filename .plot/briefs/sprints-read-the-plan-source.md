## Implementation brief — sprints-read-the-plan-source

- **Plan (canonical):** `docs/plans/2026-12-14-sprints-read-the-plan-source.md` on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4232 merged
- **Branch:** `bug/sprints-read-the-plan-source` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review on)

This is the only slice of the plan. No other slice waits on it or precedes it.

### What to build

Issue #4230, measured 2026-12-14: a plan joined sprint `plot-runs-what-is-installed` through `b823f49df` on `origin/main`. The main checkout lagged by 2 commits. `/api/board` and `/api/fleet` listed 7 members while `origin/main` held 8, and both showed 8 only after `git pull --ff-only`. Your fix is right when that scenario lists 8 with the checkout unpulled.

The cause: `docs/sprints/active/` holds only symlinks (mode 120000), and the ref readers keep only modes 100644 and 100755. The ref arm lists no sprint, so the working tree is the only source. Add one domain reader that resolves the symlinks at a ref, and move the readers onto it. The plan is canonical; this brief is orientation.

### Settled decisions — do not re-derive them

- **One resolver, in the domain.** `activeSprintFiles(refs, ref, sprintDir)` in `packages/domain/src/workflows/active-sprints.ts`. It lists `<sprintDir>` once, takes `active/*.md` entries of mode 120000, 100644 or 100755, reads each link target through `refs.showFile`, resolves it against `active/`, and reads the target blob. It returns `PortResult<readonly { path, entry, text }[]>`. Move the body of `resolveEntry` (`sprint-scope-ref.ts:42`) into it. `sprintScopeRef` keeps its refusals `sprint-link-escapes` and `sprint-link-missing` and its count rule through `sprintScope`. In the new function, an escaping link or a target that is no regular file drops that one sprint and does not fail the listing. The function reads only through the `Refs` port: no `fs`, no `git` call (layering rule).
- **Why not fix the ref arm's mode filter.** `readRefFiles` (`board.ts:967-991`) drops 120000 on purpose, so `planPathsInTree` names each plan once. Admitting links there would double-count plans. Sprints need their own resolver.
- **Three readers, none lists `active/` itself.** `readSprints` (`board-card-reads.ts:159`) becomes `activeSprintFiles` plus `sprintRecordOf`. `readOwnEstate` (`board.ts:2818`) and `collectSprints` (`board.ts:1986`) call `activeSprintFiles` plus `parseSprintContent`. `sprintScopeRef` shares the function.
- **Fleet reads the ref.** `sprintMembership` (`fleet.ts:8658`) and `activeSprints` (`fleet.ts:8715`) read `activeSprintFiles` at `origin/<default branch>` through `refsFor(opts)`. They fall back to `workingTreeSprints` only where the ref does not resolve (`collectPlanSources` reports `resolved: false`). Both are already `async`; no caller changes shape.
- **The working tree still only adds.** `mergeSprints` (`board.ts:2005`) keeps its one-directional merge: the ref wins by slug, and a sprint only the checkout holds keeps its card. No `notPushed` marker (`[question-local-only-card]`, recommended no).
- **Leave `plot-sprint-release.sh` alone** (`[question-sprint-release]`, recommended leave). `check-shell-lines.sh` ratchets shell growth; do not touch `.sh` here. Do not move `release-finish`, `deliver`'s `tickSprint`, the sprint-member gate or `plot-reconcile-scan.sh` §21-§22: the plan audits them as deliberate checkout or booking-tree readers.
- **A linked Closed sprint still shows** (`[question-phase-vs-link]`, recommended yes). The ref reader takes "active" from the link. The fleet row's `sprint` keeps its `Active` test.
- **No new spawn.** Use `listBlobs`, `showFile` and `readBlobs`, as `readOwnEstate` does for plans. The ratchet *One place reaches a process* must not grow.
- **The fixture carries the real mode.** The refs fixture must build `docs/sprints/active/<slug>.md` as a mode-120000 entry whose blob is the target (`../<dated>.md`), and the sprint file as a regular blob. The 2026-08-27 plan `the-board-reads-the-ref-not-the-checkout` built `active/` from regular files, and that is why its sprint half never took effect. A fixture with regular files hides this defect.
- **Carried rules:** absent is not false (an unresolved ref falls back to the checkout; it does not read as "no sprints"); a domain function takes readings as values and returns a `PortResult`, not a throw. Write every new function as an arrow.

### Done when

The plan's `## Slices` `tests:` block is the specification. Tests that fail before the change:

- `packages/domain/test`: `activeSprintFiles` over a fixture with a mode-120000 `active/<slug>.md` targeting `../<dated>.md` returns the text and entry name (fails before: export missing). An escaping link and a link to a missing path each drop that sprint and keep the others. `readSprints` over the same fixture lists the sprint (fails before: lists none). `sprintScopeRef` returns the same scope as before over the same fixture; this guards the moved resolver.
- `packages/board/test`: a build whose checkout holds the sprint with 7 members and whose `origin/main` holds 8 lists 8, and a checkout-only sprint still lists (fails before: 7). `sprintMembership` maps the 8th plan's slug and `activeSprints` counts it with the checkout unpulled (fails before: neither). `/api/fleet`'s `sprints` lists the member while the checkout lags, with `planSource.behind` of 2 (fails before: 7).

Update the TSDoc of `workingTreeSprints`, `sprintMembership` and `activeSprints` (the plan's Docs line), and `skills/plot/scripts/README.md` if a row names the sprint source. Keep the TSDoc factual.

Plus: add a changeset (`'plot'` or `@plot-pm/board`, description first, `bumps:` block last, a `plan:` line after the description). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Commit no generated bundle (`check-no-bundle-diff.sh`). No `.sh` file should change, so `check-shell-lines.sh` has nothing to pay.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/workflows/active-sprints.ts` (new), `packages/domain/src/adapters/sprint-scope-ref.ts`, `packages/domain/src/workflows/board-card-reads.ts`, `packages/board/src/server/board.ts` (the sprint reads only), `packages/board/src/server/fleet.ts` (`sprintMembership`, `activeSprints`), the refs fixture, their tests, and the changeset. No other branch of this plan is in flight. Check `/plot-pulse` for other plans touching `board.ts` or `fleet.ts` before a large edit, since both files are large and hot.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
