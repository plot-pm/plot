## Implementation brief — one-person-one-agent-path (slice: Board respects a turned-off extension)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-board-respects-a-turned-off-extension` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice has no `waits:` line and no slice below it depends on it. It is stop 4 of the measured path (`docs/internal/path-measurements/2026-12-21.md`, finding #4357). It is independent of the other board slices (#4355 probe, #4356 stop); none of them edits `extensions.ts`.

### What to build

Measured 2026-12-21: a test project turned its installed plugins off in `.claude/settings.local.json` (`"enabledPlugins": { "<plugin>@<marketplace>": false }`). Its Claude Code session loaded none of them. Its board still loaded an installed board extension and showed the Delivery tab, the fleet controls and a "Fleet scan blind" banner, from the installed board and from a board started from `main`.

The cause is in `loadBoardExtensions` (`packages/board/src/server/extensions.ts:204`). It takes the registry's roots from `applicableRoots` (`extensions.ts:124`), which keeps one install per plugin key by scope (`local`, then `project`, then `user`). A `user`-scope install applies to every repository on the machine, and nothing reads the project's `enabledPlugins`. `loadAndStartExtensions` (`board-composition.ts:29`) is the one caller that builds the sources.

Make the board load a registry extension only where Claude Code would enable its plugin for that project. A `false` for the plugin's key in `enabledPlugins` excludes it. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The key is the registry's plugin key.** `installed_plugins.json` keys its `plugins` map by `<name>@<marketplace>`, and `enabledPlugins` uses the same string. `applicableRoots` reads `Object.values(registry.plugins)` today and drops the key; read `Object.entries` instead, so the key is at hand where the root is chosen. Match the whole key, never the part before `@`: a marketplace may serve a plugin under any name, as `plotInstallRecords` (`packages/domain/src/rules/plugin-install.ts`) already notes.

**Precedence is Claude Code's, and it is the scope order again.** Read `enabledPlugins` from `<repo>/.claude/settings.local.json`, then `<repo>/.claude/settings.json`, then the user's `~/.claude/settings.json`. The most specific file that names the key wins, so a `true` in the local file beats a `false` in the project file. The issue's expected behaviour names only the project's two files; the user file is the third layer of the same merge, and reading only two of three is the partial rule that goes wrong when a person turns a plugin off for every project. If you read only the two, say so in the PR body and name the third as the gap. Do not guess: write the precedence test first.

**A key no file names is enabled.** Absent is not false. A missing file, a file that does not parse, an `enabledPlugins` that is not an object and a value that is not the boolean `false` each leave the plugin loaded. Only a literal `false` excludes it. Log one line per excluded plugin, in the loader's existing `[board] board extension skipped: …` form, so a person who wonders why a tab is missing finds the reason.

**The repository the settings belong to is the main checkout.** `loadAndStartExtensions` already resolves `repoRoot` through `stateHomeAtSync`, so a worktree reads the main checkout's `.claude/`. Reuse that value for the settings path. A `settings.local.json` is per checkout and is not committed, so reading a worktree's own copy would answer differently per worktree.

**The running board's own root is not a registry plugin and stays.** `ownRoot` carries no `enabledPlugins` key and is the board's own plugin. Do not filter it. The trap is a registry root that equals `ownRoot` (the board runs from the installed plugin): `loadBoardExtensions` deduplicates by real path, so the root loads through `ownRoot` whatever the registry says. The test must use an extension root that differs from `ownRoot`. If you find that the measured stop needs `ownRoot` filtered as well, stop and report it rather than choose.

**Layering.** The precedence rule is a domain rule that takes readings as values: the three parsed settings objects and the plugin key in, `enabled | disabled` out, in `packages/domain/src/rules/` as an arrow function, with a unit test beside it. The reading of the three files belongs where the registry is read (`adapters/plugin-registry/`), not in `extensions.ts` and not in the rule. The domain may import `zod` and nothing else outside `adapters/` (the Domain purity gate), so the rule parses nothing from disk. `applicableRoots` gains a parameter for the answer; it does not read a file.

**Rules carried over unchanged:** absent is not false; read an error, never an empty answer, as a refusal to load; a registry that does not parse adds no root (already so, keep it).

**Out of scope:** the probe (#4355) and `--stop` (#4356), the extension contract, `replaces`, what any extension does once loaded, and any change to which scope's install applies.

### Done when

The plan's slice line is the specification: the board loads an extension only where the project's `enabledPlugins` does not turn its plugin off. The test the plan names fails first: **a `user`-scope extension set to `false` in the project's local settings is not loaded; without that setting it is.** Lift these assertions, each because a naive fix passes without them:

- Drive `loadBoardExtensions` (or `loadAndStartExtensions`) with a registry holding a `user`-scope install whose root carries a real `board-extension.json`, as `packages/board/test/unit/board-extension.test.ts:76` does. Assert the extension is absent with `false` in the local file and present with no setting. A test that stubs `applicableRoots` passes with the filter in the wrong place.
- Assert the same extension is present when the local file says `true` and the project file says `false`, and absent when the project file says `false` and the local file is missing. This catches a fix that reads one file only, or lets any `false` win.
- Assert it is present for a missing settings file, a file holding invalid JSON, and an `enabledPlugins` that is an array. This catches a fix that treats unreadable as off.
- Assert a plugin with the same name under another marketplace is not excluded by a `false` for the first. This catches a prefix match.
- Assert the exclusion is logged by name, and that the board's own root still loads.
- Keep the existing tests in `board-extension.test.ts` and `builtin-extensions.test.ts` green without editing their expectations.

Plus: add a changeset (description first, `bumps:` block last; package `'@plot-pm/board': patch`, plus `'plot': patch` only if the shipped bundle needs it — read `scripts/check-changeset-packages.sh`). Write each function you add as an arrow. Do not commit the rebuilt `board-server.mjs`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not at stake; if that changes, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. It records `→ #<number>` on this branch's line under `### Board respects a turned-off extension` in the plan's `## Slices`; never edit the plan by hand. Push the first real commit as soon as it exists. Do not write `State:` or `Approved:` lines in any plan by hand: `plot-state-gate.sh` refuses it.

### Scope guard

Owned: `packages/board/src/server/extensions.ts` (`applicableRoots`, `loadBoardExtensions`), `packages/board/src/server/board-composition.ts` (`loadAndStartExtensions`), a new rule under `packages/domain/src/rules/` and its test, the settings reader beside `adapters/plugin-registry/`, and their tests.

Other slices of this plan in flight, read from the plan's Status and Slices on `c1c5a0703`: `bug/the-board-probe-prefers-its-own-install` (#4355, `plot-board-probe.sh` and `pluginArtifact`) and `bug/the-board-stop-reads-its-own-port` (#4356, `plot-boardctl.sh`) own other files. `plugin-artifact.ts` reads the same registry for the probe: leave it alone, because the probe answers which board to start, not which extension to load.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
