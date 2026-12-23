## Implementation brief — public-plot-narrows-to-planning (slice: Tab takeover)

- **Plan (canonical):** `docs/plans/2026-12-15-public-plot-narrows-to-planning.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4260 merged
- **Branch:** `feature/a-tab-extension-takes-over-a-built-in-tab` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice follows `feature/the-board-shows-a-release-view` in heading order and precedes `infra/the-kept-board-leaves-the-board-group`. It builds on the extension point that `feature/board-loads-a-tab-extension` (#4264) merged. No `waits:` line names another branch.

### What to build

A tab served from outside this repository cannot be checked there today. The in-repo Delivery extension has id `delivery` and names no client module, so a private plugin that ships its own `delivery` extension is skipped by the loader (`loadBoardExtensions` in `packages/board/src/server/extensions.ts` logs `id 'delivery' is already loaded` and drops the second one). Even if it loaded, `App.tsx` renders `tab === 'delivery' && delivery` first (`:1566`) and reaches the generic `ExtensionTab` branch (`:1601`) only for other ids. jwloka decided on 2026-12-17 that an extension with a client takes over a built-in tab of the same id, so the tab can be exercised from outside before the built-in copy leaves in `infra/remove-the-delivery-tab`.

Four changes, per the plan's slice line:

1. **Loader: replace by client.** In `loadBoardExtensions`, where a second extension carries an id already loaded: if the loaded one has `clientPath === null` and the new one has a client, replace the loaded entry in place (keep its position in the list). Every other same-id case stays as it is — skipped and named in the log: loaded has a client, or the new one has none.
2. **Kept listing.** `shownExtensions` (`packages/board/src/app/lib/tab-renderers.ts`) drops the `delivery` entry where no Delivery renderer is registered. Keep the entry where the listing says `client: true`, because the renderer for it is the extension's own. Keep the filter for a `delivery` listing with no client.
3. **Render.** In `App.tsx`, a `delivery` listing with `client: true` renders through `ExtensionTab`; the built-in `deliveryTab()` renderer is used only for a listing without a client. The tab shows once in the nav (`:1413` builds the nav from the listing; check that no second `delivery` button appears).
4. **Mount context.** `BoardExtensionContext` (`packages/board/src/contract/extension.ts:94`) gains what a tab needs to behave like a built-in one: the board payload, the `/api/events` stream and the board's open-plan action (`onOpenPlanFile`, `App.tsx:1065`, which answers whether it opened). `ExtensionTab` builds the context from them. The stream is the board's existing one (`app/lib/event-listener.ts`, `GET /api/events`); do not open a second connection per extension.

### Decisions the plan settles — do not re-derive them

**The takeover is by client, not by a flag or a list order.** Rejected: letting any later same-id extension replace an earlier one. A same-id extension with no client stays skipped, because it renders nothing and would blank a working tab; the fixture asserts that case. Rejected: a new `replaces:` field in `board-extension.json` — the client's presence is already in the listing (`client: boolean`) and the contract stays as it is.

**The context stays narrow.** It grows by three members and nothing else. An extension still reaches the board only through `context` and `@plot-pm/domain`, never through a path under `packages/board/src` (`[decision-tab-extension]`). Do not widen it for the in-repo Delivery tab: that tab keeps its own registered renderer and is deleted by `infra/remove-the-delivery-tab`.

**The server half is not part of the takeover.** The built-in fleet routes activate by loaded extension id (`builtin-extensions.ts`, `activeParts`). With a client-bearing `delivery` extension loaded in place of the in-repo one, that activation still matches the id. Report what you find (which routes stay served, whether anything double-registers) rather than redesigning it; no fleet-payload change belongs in this slice.

**Rules carried over unchanged.** A missing or unreadable registry adds no tab and is not an error: read `PluginRegistry.read()`'s `ok`, not the emptiness. A malformed file or a module that does not load is named in the log and skipped, never fatal. An unknown `?tab=` still answers `planning` with no redirect.

### Done when

The plan's tests line for this slice is the specification: a fixture extension outside the repository with id `delivery` and a client replaces the built-in Delivery tab, shows once, receives an event from `/api/events` and opens a plan; a same-id extension without a client is still skipped. Each assertion below exists because a naive implementation passes without it:

- **Fixture outside the repository.** Write it to a `mkdtemp` directory outside the repository root, register it in a fixture plugin registry, and import nothing under `packages/board/src`. An in-repo fixture passes with a loader that resolves paths relative to the repo. Extend `packages/board/test/integration/extension-outside-repo.test.ts` or add a sibling file. Remove the directory by the exact name `mkdtempSync` returned, never by a glob (the owned-run wrapper fails a run on a leaked entry).
- **Shows once.** Assert exactly one `delivery` nav button and one `data-extension-tab="delivery"` container. Catches a replacement that appends instead of replacing, and a listing that keeps both.
- **Event delivered.** The fixture client records an event it receives through the context after the board emits one on `/api/events`. Catches a context that carries the payload but no stream, which renders a tab that never updates.
- **Plan opens.** The fixture client calls the open-plan action with a plan file and the plan modal opens (or the click is remembered until the cards land, as `onOpenPlanFile` does). Catches a context action that is a no-op.
- **No-client same-id stays skipped.** Add the case to `packages/board/test/unit/board-extension.test.ts` with the log line asserted. Catches a loader that replaces on any same-id.
- **Replacement only upward.** A loaded extension that already has a client is not replaced by a second one. Catches last-wins.
- **`shownExtensions` unit cases** in the existing tab-renderer test: `delivery` with `client: true` is kept with no renderer registered; with `client: false` it is dropped.
- **The in-repo Delivery tab is unchanged** when no outside extension is installed: the existing `board-tabs-follow-extensions.test.ts` keeps passing.

Plus the repo's gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. `board-server.mjs` and the other generated bundles are never committed in a PR (`scripts/check-no-bundle-diff.sh`): run `pnpm build:board` only to test locally, then restore generated paths before pushing. This slice carries no changeset — the plan books one `'plot': minor` changeset in `docs/docs-describe-the-planning-core`.

This slice touches no `.sh` file under `skills/`. If a change does, `scripts/check-shell-lines.sh` refuses a PR whose shell is longer than at its merge base, and the growth is paid for in the same change.

New functions are arrows, with factual TSDoc on exports (the repo's rule follows the diff, not the file).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan — never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subjects follow `plot: <description>`.

### Scope guard

This branch owns: `packages/board/src/server/extensions.ts`, `packages/board/src/contract/extension.ts`, `packages/board/src/app/lib/tab-renderers.ts`, the nav and render branches in `packages/board/src/app/App.tsx`, `packages/board/src/app/components/ExtensionTab.tsx`, and the tests above. It does not touch `packages/fleet`, `hooks/hooks.json`, `scripts/check-planning-core.sh`, `packages/domain` rules, or any file in the plan's move set.

Other slices of this plan: `infra/the-kept-board-leaves-the-board-group` (next) moves shared pieces out of the board group and rewrites `server/index.ts`, `server/board.ts` and `controllers/board-answer.ts`; it may also edit `App.tsx` imports, so keep this slice's `App.tsx` diff to the nav and render branches named above. `infra/remove-the-delivery-tab` comes after it and deletes the in-repo Delivery extension.

If you find something the plan did not anticipate — in particular how the built-in server part interacts with a client-bearing same-id extension — report it rather than improvising outside scope.
