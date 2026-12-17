## Implementation brief — public-plot-narrows-to-planning (slice: Board tab extension point)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `feature/board-loads-a-tab-extension` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This is the first slice of eleven and the tracer. Nothing waits on it by a `waits:` line, but every later slice assumes the board can load a tab it does not contain: `infra/remove-the-delivery-tab` deletes the in-repo Delivery extension this slice creates, and `feature/the-board-shows-a-release-view` lands before that deletion so release approval never disappears.

### What to build

The board has three hard-coded tabs. `boardTabOf` (`packages/domain/src/rules/board-tab.ts`) answers `discovery`, `planning` or `delivery` from a closed list plus the legacy values `stories`, `plans`, `board`, `agents`; `App.tsx` repeats the list in its nav (`:1372-1376`) and switches on `tab === 'delivery'` at about a dozen sites (`:613`, `:630`, `:869`, `:898`, `:929`, `:968`, `:1521`). Public Plot must run with no Delivery tab, and a private plugin must be able to add one. Measured 2026-12-15 on `0d43a2b00`: 29 components, 33 `agent-rows` files and 39 server files exist only to serve that tab, and removing it today also removes release approval.

Build one extension point, per `[decision-tab-extension]`:

1. **Contract.** A plugin root may carry `board-extension.json`. It names one ES module; the module exports a tab id, a label, its server routes and a client module. Write the schema in zod, in `packages/board/src/contract/` or beside the loader. A malformed file is named in the log and skipped, never fatal.
2. **Loader.** `packages/board/src/server/` reads the plugin registry through the existing port `ports/plugin-registry.ts` (adapter `adapters/plugin-registry/plugin-registry-file.ts`; `rules/plugin-install.ts` decides which install applies per scope). For each applicable install whose root carries the file, load the module. A root without the file adds nothing.
3. **Server mount.** Routes mount under `/api/ext/<id>/`; the client module is served by the board. Both use the board's existing same-origin and body-reading helpers; do not add a second HTTP style.
4. **Domain.** `boardTabOf(param, extensionIds)` answers the built-in tabs plus the installed ids. An unknown or uninstalled `?tab=` still answers `planning` with no redirect. Keep it an arrow function with factual TSDoc, per the domain package's rules. The tab type widens from the literal union to built-ins plus `string`; keep `Object.prototype.hasOwnProperty` guards (the existing test asserts `constructor` answers `planning`).
5. **Client.** `App.tsx` renders nav buttons from the answer, imports the client module on demand and calls `mount(element, context)` into the tab's container. The `context` type is the only surface an extension sees besides `@plot-pm/domain`.
6. **Delivery behind the point.** The existing Delivery tab becomes the in-repo extension, behaviour unchanged. With it registered the board shows three tabs; with none, Discovery and Planning only. `?tab=agents` and `?tab=delivery` redirect to `planning` when no extension answers them.

### Decisions the plan settles — do not re-derive them

**An extension carries its own renderer, because the board cannot know a private tab's components.** Rejected: a registry of slot components inside `packages/board/src`, which makes every private tab a PR into this repository and defeats the removal. The point is `mount(element, context)`, framework-neutral.

**An extension reaches the board only through `context` and `@plot-pm/domain`, never through a path under `packages/board/src`.** The outside-repo fixture is how this is proven; see Done when. The in-repo Delivery extension is the one place that may import board internals, because it moves unchanged and is deleted by `infra/remove-the-delivery-tab`. If making it unchanged forces an import the context type cannot carry, keep the import, name it in the PR body, and do not widen `context` for it. Report it rather than redesigning the Delivery tab.

**The registry is the source, not a directory scan.** The board already resolves which plugin install applies (`rules/plugin-install.ts`: `local`, then `project`, then `user`; a `project` entry for another repository does not apply). A scan of `~/.claude/plugins/` would read the marketplace checkout, which tracks unreleased commits — measured 2026-12-10, the board ran unreleased code for exactly that reason.

**A missing or unreadable registry adds no tab and is not an error.** `PluginRegistry.read()` answers `unaskable` with reason `unread`; read the exit, not the emptiness. Absent is not false.

**No new Delivery behaviour, no fleet-payload change, no removal in this slice.** The board payload, `packages/fleet`, the hook and every skill stay as they are. The gate-split, domain, board seams and the host slice come after this one; the Delivery removal comes last.

### Done when

The plan's tests list for this slice is the specification. Each assertion below exists because a naive implementation passes without it:

- `packages/domain/test/board-tab.test.ts` — `boardTabOf` answers an installed extension id and answers `planning` for an unknown or uninstalled id. Fails before: the signature takes no extension list. Catches a loader that works while the URL still ignores the tab.
- `packages/board/test/unit/board-extension.test.ts` — a fixture plugin root with `board-extension.json` mounts its route under `/api/ext/<id>/` and serves its client module; a root without the file adds nothing; a malformed file is named and skipped. Catches a loader that throws on one bad plugin and takes the board down.
- `packages/board/test/integration/extension-outside-repo.test.ts` — a fixture extension written to a `mkdtemp` directory **outside the repository root**, registered in a fixture plugin registry and importing nothing under `packages/board/src`, shows its tab, answers its route and mounts its client module. Fails before: no loader. This is the proof of the "no path under `packages/board/src`" rule; an in-repo-only test passes with a loader that resolves paths relative to the repo. Remove the directory by the exact name `mkdtempSync` returned, never by a glob (the owned-run wrapper fails a run on a leaked entry).
- `packages/board/test/integration` — with the in-repo Delivery extension the board shows three tabs; with none it shows Discovery and Planning only. Catches an extension that is hard-wired on.

Plus the repo's gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. `board-server.mjs` and the other generated bundles are never committed in a PR (`scripts/check-no-bundle-diff.sh`): run `pnpm build:board` only to test locally, then restore generated paths before pushing. This slice carries no changeset — the plan books one `'plot': major` changeset in `docs/docs-describe-the-planning-core`.

This slice touches no `.sh` file under `skills/`. If a change does, `scripts/check-shell-lines.sh` refuses a PR whose shell is longer than at its merge base, and the growth is paid for in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan — never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`.

### Scope guard

This branch owns: `packages/domain/src/rules/board-tab.ts` and its test, a new loader and contract under `packages/board/src/server/` and `packages/board/src/contract/`, the nav and mount in `packages/board/src/app/App.tsx`, the in-repo Delivery extension registration, and the new tests above. It does not touch `packages/fleet`, `hooks/hooks.json`, `scripts/check-planning-core.sh` (the next slice, `infra/planning-core-removal-gate`, owns it) or any file in the plan's move set.

No other slice of this plan is claimed or merged at dispatch (`Started:` records: none), so no collision is known. `infra/planning-core-removal-gate` is the next slice by heading order; it may add its own files to `scripts/` and `ci.yml` and shares none of this branch's paths.

If you find something the plan did not anticipate — in particular, how the in-repo Delivery tab gets registered through the same loader — report it rather than improvising outside scope.
